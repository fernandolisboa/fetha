"use client";

import { useId, useState, useTransition, type RefObject } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { deleteChatConversationAction, renameChatConversationAction } from "../actions";
import { t } from "../strings";
import { MAX_TITLE_CHARS, type ChatConversationSummary } from "../types";

interface DialogProps {
  conversation: ChatConversationSummary;
  finalFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

export function RenameConversationDialog({
  conversation,
  finalFocus,
  onClose,
  onRenamed,
}: DialogProps & { onRenamed: (title: string) => void }) {
  const id = useId();
  const [title, setTitle] = useState(conversation.title);
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();

  function save() {
    startSaving(async () => {
      try {
        const result = await renameChatConversationAction(conversation.id, title);
        if (result.status !== "ok") {
          setFailed(true);
          return;
        }
        onRenamed(result.title);
        onClose();
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent showCloseButton={false} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{t.renameDialog.title}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{t.renameDialog.label}</Label>
            <Input
              id={id}
              value={title}
              maxLength={MAX_TITLE_CHARS}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </div>
          {failed ? <ErrorNotice>{t.renameDialog.failed}</ErrorNotice> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.renameDialog.cancel}
            </Button>
            <Button type="submit" disabled={saving || title.trim() === ""}>
              {t.renameDialog.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteConversationDialog({
  conversation,
  finalFocus,
  onClose,
  onDeleted,
}: DialogProps & { onDeleted: () => void }) {
  const [failed, setFailed] = useState(false);
  const [deleting, startDeleting] = useTransition();

  function remove() {
    startDeleting(async () => {
      try {
        // "not_found" means it is already gone, which is what was asked.
        await deleteChatConversationAction(conversation.id);
        onDeleted();
        onClose();
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent showCloseButton={false} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{t.deleteDialog.title}</DialogTitle>
          <DialogDescription>{t.deleteDialog.body(conversation.title)}</DialogDescription>
        </DialogHeader>
        {failed ? <ErrorNotice>{t.deleteDialog.failed}</ErrorNotice> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t.deleteDialog.cancel}
          </Button>
          <Button type="button" variant="destructive" disabled={deleting} onClick={remove}>
            {t.deleteDialog.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
