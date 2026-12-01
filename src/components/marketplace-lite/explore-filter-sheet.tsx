import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";

export interface FilterSheetOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ExploreFilterSheetProps {
  open: boolean;
  title: string;
  options: readonly FilterSheetOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}

/**
 * Accessible mobile Bottom Sheet for single-choice filter selection (Store / Sort).
 * Handles Escape key, backdrop click, scroll locking, focus trapping, and focus restoration.
 */
export function ExploreFilterSheet({
  open,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
  triggerRef,
}: ExploreFilterSheetProps) {
  const headingId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  // Scroll lock & focus management
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef?.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Move focus inside dialog
    const focusTimer = window.setTimeout(() => {
      const activeRadio = sheetRef.current?.querySelector<HTMLElement>(
        '[role="radio"][aria-checked="true"]'
      );
      (activeRadio ?? closeBtnRef.current)?.focus();
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "Tab" && sheetRef.current) {
        const focusables = Array.from(
          sheetRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose, triggerRef]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="explore-sheet-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="explore-sheet"
      >
        <div className="explore-sheet__handle" aria-hidden="true" />

        <div className="explore-sheet__header">
          <h3 id={headingId} className="explore-sheet__title">
            {title}
          </h3>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="explore-sheet__close"
            aria-label={`Đóng ${title}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="explore-sheet__list" role="radiogroup" aria-labelledby={headingId}>
          {options.map((option) => {
            const isSelected = option.value === selectedValue;
            return (
              <button
                key={option.value || "__all__"}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={option.disabled}
                onClick={() => {
                  onSelect(option.value);
                  onClose();
                }}
                className={`explore-sheet__option ${isSelected ? "is-selected" : ""}`}
              >
                <span className="truncate">{option.label}</span>
                {isSelected && <Check size={17} className="shrink-0 text-[#C3441B]" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
