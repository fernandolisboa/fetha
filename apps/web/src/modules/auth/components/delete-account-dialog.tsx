"use client";

import { useActionState, useState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { deleteAccountAction } from "../actions";
import { t } from "../strings";

const labels = t.deleteAccount;

export function DeleteAccountDialog() {
  const [open, setOpen] = useState(false);
  const [state, formAction, isPending] = useActionState(deleteAccountAction, initialActionState);
  const { formRef, fieldErrors } = useRefusedForm(state);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="destructive" />}>
        {labels.open}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.dialogTitle}</DialogTitle>
          <DialogDescription>{labels.dialogDescription}</DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={formAction} className="flex flex-col gap-4">
          {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}
          <AuthField
            id="delete-account-password"
            name="password"
            label={labels.passwordLabel}
            type="password"
            autoComplete="current-password"
            error={fieldErrors.password}
            required
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>
              {labels.cancel}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>
              {labels.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
