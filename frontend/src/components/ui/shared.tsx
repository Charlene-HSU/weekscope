import type { InputHTMLAttributes, ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { useContent } from "@/content";
import { errorKey } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button, type ButtonProps } from "./button";
import {
  TooltipRoot,
  TooltipPortal,
  TooltipPopup,
  TooltipPositioner,
  TooltipTrigger,
} from "./tooltip";
import {
  DialogRoot,
  DialogPortal,
  DialogBackdrop,
  DialogPopup,
  DialogTitle,
  DialogDescription,
} from "./dialog";

export function Feedback({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <p
      role={alert ? "alert" : "status"}
      className={cn("flex items-start gap-2 text-body", alert ? "text-red" : "text-green")}
    >
      {alert && <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      {children}
    </p>
  );
}
export function Failure({ retry, error }: { retry: () => void; error?: unknown }) {
  const { copy } = useContent();
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-4">
      <Feedback alert>{error ? copy[errorKey(error)] : copy.error}</Feedback>
      <Button onClick={retry}>{copy.retry}</Button>
    </div>
  );
}
export function Loading() {
  const { copy } = useContent();
  return (
    <p role="status" className="text-paragraph text-gray">
      {copy.loading}
    </p>
  );
}
export function IconButton({ label, children, ...props }: ButtonProps & { label: string }) {
  return (
    <TooltipRoot>
      <TooltipTrigger
        render={
          <Button {...props} aria-label={label} size="icon">
            {children}
          </Button>
        }
      />
      <TooltipPortal>
        <TooltipPositioner>
          <TooltipPopup>{label}</TooltipPopup>
        </TooltipPositioner>
      </TooltipPortal>
    </TooltipRoot>
  );
}
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn("field", className)} />;
}
export function Modal({
  title,
  description,
  onClose,
  finalFocus,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  finalFocus?: () => HTMLElement | boolean;
  children: ReactNode;
}) {
  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogPopup
          className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto"
          finalFocus={finalFocus}
        >
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
          {children}
        </DialogPopup>
      </DialogPortal>
    </DialogRoot>
  );
}
