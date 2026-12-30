"use client";

import { useEffect, useRef, useState } from "react";

import type { RecordReview } from "../recorded-repeats";
import type { RepeatAnswers } from "../repeat-answers";

import { createReceiverGate } from "./receiver-gate";

export function answersOf(review: RecordReview, different: ReadonlySet<string>): RepeatAnswers {
  return {
    basis: review.basis,
    different: review.repeats.map(({ id }) => id).filter((id) => different.has(id)),
  };
}

export function useRepeatsReview() {
  const [review, setReview] = useState<RecordReview | null>(null);
  const [different, setDifferent] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState(false);
  const [gate] = useState(createReceiverGate);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasReviewing = useRef(false);
  const basis = review?.basis;

  useEffect(() => {
    if (basis) {
      wasReviewing.current = true;
      headingRef.current?.focus();
    } else if (wasReviewing.current) {
      wasReviewing.current = false;
      titleRef.current?.focus();
    }
  }, [basis]);

  function back() {
    setReview(null);
    setDifferent(new Set());
    setGone(false);
  }

  function receive(next: RecordReview) {
    // Nothing left to answer about: back to the form, to be sent again.
    if (next.repeats.length === 0) {
      back();
      setGone(true);
      return;
    }
    setGone(false);
    setReview(next);
  }

  const state = {
    review,
    different,
    gone,
    answers: review ? answersOf(review, different) : undefined,
    // Taken when a submit is sent: its review is dropped if the dialog closed meanwhile.
    receiver: () => gate.receiver(receive),
    setSame: (id: string, same: boolean) => {
      setDifferent((current) => {
        const next = new Set(current);
        if (same) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    back,
    reset: () => {
      gate.close();
      wasReviewing.current = false;
      back();
    },
  };

  // The refs stay outside `state`, which dialogs read while rendering.
  return { state, titleRef, headingRef };
}

export type RepeatsReview = ReturnType<typeof useRepeatsReview>["state"];
