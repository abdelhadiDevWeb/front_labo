"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AtSign, Loader2 } from "lucide-react";
import {
  searchSupportMentions,
  SupportMentionUser,
} from "@/lib/api";

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  mentionedUserId: string | null;
  onMentionChange: (user: SupportMentionUser | null) => void;
  /** Labs mention suppliers; suppliers mention labs. */
  audience: "suppliers" | "labs";
  placeholder?: string;
  rows?: number;
  required?: boolean;
  className?: string;
  disabled?: boolean;
};

type MentionQuery = {
  start: number;
  query: string;
};

type ListPosition = {
  left: number;
  width: number;
  bottom: number;
  maxHeight: number;
};

function findActiveMention(text: string, cursor: number): MentionQuery | null {
  const before = text.slice(0, cursor);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0) {
    const prev = before[at - 1];
    if (prev && !/\s/.test(prev)) return null;
  }
  const fragment = before.slice(at + 1);
  if (/[\s\n]/.test(fragment)) return null;
  return { start: at, query: fragment };
}

export default function SupportMentionTextarea({
  id,
  value,
  onChange,
  mentionedUserId,
  onMentionChange,
  audience,
  placeholder,
  rows = 4,
  required,
  className = "",
  disabled,
}: Props) {
  const listId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [users, setUsers] = useState<SupportMentionUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [listPos, setListPos] = useState<ListPosition | null>(null);
  const [mounted, setMounted] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  const hint =
    audience === "suppliers"
      ? "Tapez @ pour mentionner un fournisseur"
      : "Tapez @ pour mentionner un laboratoire";
  const emptyLabel =
    audience === "suppliers" ? "Aucun fournisseur trouvé" : "Aucun laboratoire trouvé";
  const listTitle =
    audience === "suppliers" ? "Fournisseurs" : "Laboratoires";

  const refreshMentionState = useCallback(
    (text: string, cursor: number) => {
      const active = findActiveMention(text, cursor);
      setMention(active);
      setOpen(!!active);
      if (!active) {
        setUsers([]);
        setLoading(false);
      }
    },
    []
  );

  const updateListPosition = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const spaceAbove = Math.max(120, rect.top - gap);
    const maxHeight = Math.min(360, spaceAbove);
    setListPos({
      left: Math.max(8, rect.left),
      width: Math.min(rect.width, window.innerWidth - 16),
      bottom: window.innerHeight - rect.top + gap,
      maxHeight,
    });
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setListPos(null);
      return;
    }
    updateListPosition();
    const onReposition = () => updateListPosition();
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, value, users.length, loading, updateListPosition]);

  useEffect(() => {
    if (!mention) return;

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      try {
        const result = await searchSupportMentions(audience, mention.query);
        if (reqId !== requestIdRef.current) return;
        if (result.success && result.data?.users) {
          setUsers(result.data.users);
          setActiveIndex(0);
        } else {
          setUsers([]);
        }
      } catch {
        if (reqId === requestIdRef.current) setUsers([]);
      } finally {
        if (reqId === requestIdRef.current) setLoading(false);
      }
    }, 180);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [mention?.start, mention?.query, audience]);

  // Clear stored mention if the @Name token was removed from the message
  useEffect(() => {
    if (!mentionedUserId) return;
    // Keep mention id as long as message still has an @ token; backend resolves by id
  }, [mentionedUserId, value]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const active = listRef.current.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, users]);

  const applyMention = (user: SupportMentionUser) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? value.length;
    const active = findActiveMention(value, cursor) || mention;
    if (!active) return;

    const before = value.slice(0, active.start);
    const after = value.slice(cursor);
    const inserted = `@${user.name} `;
    const next = `${before}${inserted}${after}`;
    onChange(next);
    onMentionChange(user);
    setOpen(false);
    setMention(null);
    setUsers([]);

    requestAnimationFrame(() => {
      const pos = before.length + inserted.length;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    onChange(next);
    refreshMentionState(next, e.target.selectionStart ?? next.length);

    if (mentionedUserId) {
      const stillHasAt = /@\S+/.test(next);
      if (!stillHasAt) onMentionChange(null);
    }
  };

  const handleSelect = () => {
    const el = textareaRef.current;
    if (!el) return;
    refreshMentionState(value, el.selectionStart ?? value.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || users.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % users.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + users.length) % users.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      applyMention(users[activeIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  const dropdown =
    open && mounted && listPos
      ? createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            style={{
              position: "fixed",
              left: listPos.left,
              width: listPos.width,
              bottom: listPos.bottom,
              maxHeight: listPos.maxHeight,
              zIndex: 10050,
            }}
            className="overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="sticky top-0 border-b border-gray-100 bg-gray-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              {listTitle}
              {mention?.query ? ` · « ${mention.query} »` : ""}
            </div>
            {loading ? (
              <div className="flex items-center justify-center gap-2 px-3 py-4 text-sm text-gray-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                Recherche…
              </div>
            ) : users.length === 0 ? (
              <div className="px-3 py-4 text-sm text-gray-500">{emptyLabel}</div>
            ) : (
              <ul className="py-1">
                {users.map((user, index) => (
                  <li key={user.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={index === activeIndex}
                      className={`flex w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left transition-colors ${
                        index === activeIndex ? "bg-blue-50" : "hover:bg-gray-50"
                      }`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyMention(user)}
                      onMouseEnter={() => setActiveIndex(index)}
                    >
                      <span className="text-sm font-medium text-gray-900">{user.name}</span>
                      {user.email ? (
                        <span className="text-xs text-gray-500 truncate max-w-full">
                          {user.email}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative">
      <textarea
        ref={textareaRef}
        id={id}
        required={required}
        rows={rows}
        disabled={disabled}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onClick={handleSelect}
        onKeyUp={handleSelect}
        onBlur={() => {
          // Delay so option click can register
          setTimeout(() => setOpen(false), 150);
        }}
        className={className}
        placeholder={placeholder}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
      />
      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-500">
        <AtSign className="w-3.5 h-3.5 shrink-0" />
        <span>{hint}</span>
      </p>
      {dropdown}
    </div>
  );
}
