"use client";

import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";

import { effortSnapshot, setEffort, subscribeToEffort } from "../effort-setting";
import { followExchange } from "../follow";
import { createPanelLoads } from "../panel-loads";
import { initialPanelState, panelReducer, panelView, type PanelEvent } from "../panel-state";
import { fetchChatConversation, fetchChatPanel } from "../read-chat";
import { askChatQuestion, readChatStream } from "../stream-reader";
import { DEFAULT_CHAT_EFFORT, type ChatSubject } from "../types";
import { takeOverPanel } from "./open-panel";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useChat(screen: ChatSubject) {
  const [state, dispatch] = useReducer(panelReducer, screen, initialPanelState);
  const [open, setOpen] = useState(false);
  const effort = useSyncExternalStore(subscribeToEffort, effortSnapshot, () => DEFAULT_CHAT_EFFORT);
  // Set when another panel of the page took over, so closing this one leaves the focus there.
  const superseded = useRef(false);
  const following = useRef(new Set<string>());
  const asked = useRef(0);
  const mounted = useRef(false);

  // The builder's and a plan's legs change under an open panel.
  if (JSON.stringify(state.screen) !== JSON.stringify(screen)) {
    dispatch({ type: "screen_changed", screen });
  }

  const supersede = useCallback(() => {
    superseded.current = true;
    setOpen(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [loads] = useState(() => createPanelLoads(fetchChatPanel, dispatch));
  const { load } = loads;

  const change = useCallback(
    (event: PanelEvent) => {
      dispatch(event);
      if (event.type === "renamed" || event.type === "deleted") void loads.restartPending();
    },
    [loads],
  );

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      superseded.current = false;
      takeOverPanel(supersede);
      dispatch({ type: "opened" });
      void load();
    }
  }

  async function follow(conversationId: string, exchangeId: string, immediately = false) {
    following.current.add(exchangeId);
    dispatch({ type: "following", exchangeId });
    const result = await followExchange(
      { conversationId, exchangeId, immediately },
      { open: fetchChatConversation, wait, alive: () => mounted.current },
    );
    following.current.delete(exchangeId);
    switch (result.kind) {
      case "settled":
        dispatch({ type: "refetched", conversation: result.conversation });
        void load();
        break;
      case "lost":
        dispatch({ type: "lost", exchangeId });
        break;
      case "gone":
        dispatch({ type: "deleted", id: conversationId });
        void load();
        break;
      case "stopped":
        break;
    }
  }

  async function send() {
    const { modelId, conversationId, subject, draft, webSearch } = state;
    if (!panelView(state).canSend || modelId === null) return;
    const question = draft.trim();
    asked.current += 1;
    const localId = `local-${String(asked.current)}`;
    dispatch({ type: "asked", localId, question, at: new Date() });

    const result = await askChatQuestion({
      conversationId,
      subject,
      question,
      modelId,
      webSearch,
      effort,
    });
    if (result.kind === "refused") {
      dispatch({ type: "refused", localId, code: result.code });
      if (result.code === "model_unavailable" || result.code === "cap_reached") void load();
      return;
    }
    if (result.kind === "failed") {
      dispatch({ type: "send_failed", localId });
      return;
    }

    const stream: { conversationId?: string; exchangeId?: string; settled: boolean } = {
      settled: false,
    };
    try {
      await readChatStream(result.body, (event) => {
        switch (event.type) {
          case "accepted":
            stream.conversationId = event.conversation.id;
            stream.exchangeId = event.exchangeId;
            following.current.add(event.exchangeId);
            dispatch({ ...event, localId });
            break;
          case "progress":
            if (stream.exchangeId) {
              const { step, ticker } = event;
              dispatch({ type: "progressed", exchangeId: stream.exchangeId, step, ticker });
            }
            break;
          case "settled":
            stream.settled = true;
            dispatch(event);
            break;
        }
      });
    } catch {
      // Handled below, the same as a stream that ends before the answer.
    }
    if (stream.settled) {
      if (stream.exchangeId) following.current.delete(stream.exchangeId);
    } else if (stream.conversationId && stream.exchangeId) {
      await follow(stream.conversationId, stream.exchangeId);
    } else {
      dispatch({ type: "send_failed", localId });
    }
  }

  async function openConversation(id: string) {
    dispatch({ type: "conversation_opening", id });
    try {
      const result = await fetchChatConversation(id);
      if (result.status !== "ok") {
        dispatch({ type: "conversation_open_failed", id, code: "not_found" });
        void load();
        return;
      }
      dispatch({ type: "conversation_opened", conversation: result.conversation });
      const pending = result.conversation.exchanges.find((item) => item.state.status === "pending");
      if (pending && !following.current.has(pending.id)) await follow(id, pending.id);
    } catch {
      dispatch({ type: "conversation_open_failed", id, code: "open_failed" });
    }
  }

  return {
    state,
    view: panelView(state),
    open,
    superseded,
    onOpenChange,
    dispatch: change,
    effort,
    setEffort,
    send,
    load,
    openConversation,
    reload: (exchangeId: string) => {
      if (state.conversationId) void follow(state.conversationId, exchangeId, true);
    },
  };
}

export type Chat = ReturnType<typeof useChat>;
