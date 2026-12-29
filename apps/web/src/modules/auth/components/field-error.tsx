export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="text-destructive text-xs text-pretty">
      {children}
    </p>
  );
}
