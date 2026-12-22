"use client";

import { useEffect, useReducer, useRef, useState } from "react";

import { loadChatPanelAction, openChatConversationAction } from "../actions";
import { initialPanelState, panelReducer, panelView } from "../panel-state";
import { askChatQuestion, readChatStream } from "../stream-reader";
import type { ChatSubject } from "../types";

const REFETCH_DELAYS_MS = [3_000, 6_000, 12_000];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useChat(screen: ChatSubject) {
  const [state, dispatch] = useReducer(panelReducer, screen, initialPanelState);
  const [open, setOpen] = useState(false);
  const following = useRef(new Set<string>());
  const asked = useRef(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function load() {
    try {
      dispatch({ type: "panel_loaded", data: await loadChatPanelAction(screen) });
    } catch {
      dispatch({ type: "panel_failed" });
    }
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      dispatch({ type: "opened" });
      void load();
    }
  }

  // The route keeps working after a dropped connection and stores what it settled, so the
  // answer is read back from the conversation.
  async function follow(conversationId: string, exchangeId: string) {
    following.current.add(exchangeId);
    for (const delay of REFETCH_DELAYS_MS) {
      await wait(delay);
      if (!mounted.current) return;
      try {
        const result = await openChatConversationAction(conversationId);
        if (result.status !== "ok") break;
        const exchange = result.conversation.exchanges.find((item) => item.id === exchangeId);
        if (exchange && exchange.state.status !== "pending") {
          following.current.delete(exchangeId);
          dispatch({ type: "refetched", conversation: result.conversation });
          void load();
          return;
        }
      } catch {
        continue;
      }
    }
    following.current.delete(exchangeId);
    dispatch({ type: "interrupted", exchangeId });
  }

  async function send() {
    const { modelId, conversationId, subject, draft } = state;
    if (!panelView(state).canSend || modelId === null) return;
    const question = draft.trim();
    asked.current += 1;
    const localId = `local-${String(asked.current)}`;
    dispatch({ type: "asked", localId, question, at: new Date() });

    const result = await askChatQuestion({ conversationId, subject, question, modelId });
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
      const result = await openChatConversationAction(id);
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
    onOpenChange,
    dispatch,
    send,
    load,
    openConversation,
  };
}

export type Chat = ReturnType<typeof useChat>;
