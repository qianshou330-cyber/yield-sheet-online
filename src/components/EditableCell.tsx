import { useEffect, useRef, useState } from 'react';
import { formatRate, parseRateInput } from '../utils/format.ts';

interface EditableTextCellProps {
  value: string;
  placeholder?: string;
  align?: 'left' | 'center' | 'right';
  listId?: string;
  className?: string;
  ariaLabel: string;
  onCommit: (nextValue: string) => void;
  onNavigate?: (dir: 'next' | 'prev' | 'down') => void;
}

export function EditableTextCell({
  value,
  placeholder = '点击录入',
  align = 'center',
  listId,
  className = '',
  ariaLabel,
  onCommit,
  onNavigate,
}: EditableTextCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const composingRef = useRef(false);
  const committedRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  const finish = (shouldSave: boolean, nav?: 'next' | 'prev' | 'down') => {
    if (committedRef.current) return;
    committedRef.current = true;
    setEditing(false);
    if (shouldSave) {
      const trimmed = draft.trim();
      if (trimmed !== value) {
        onCommit(trimmed);
      }
    } else {
      setDraft(value);
    }
    if (nav && onNavigate) {
      onNavigate(nav);
    }
  };

  if (editing) {
    return (
      <div className={`cell-inner cell-editing ${className}`}>
        <input
          ref={inputRef}
          className="inline-input"
          size={1}
          style={{ textAlign: align }}
          value={draft}
          list={listId}
          autoFocus
          aria-label={ariaLabel}
          onChange={(e) => setDraft(e.target.value)}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (composingRef.current) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true, 'down');
            } else if (e.key === 'Tab') {
              e.preventDefault();
              finish(true, e.shiftKey ? 'prev' : 'next');
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      className={`cell-inner cell-editable ${align === 'center' ? 'cell-center' : align === 'left' ? 'cell-left' : ''} ${className}`}
      onClick={() => {
        committedRef.current = false;
        setDraft(value);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          committedRef.current = false;
          setDraft(value);
          setEditing(true);
        }
      }}
    >
      {value ? (
        <span>{value}</span>
      ) : (
        <span className="empty-hint">{placeholder}</span>
      )}
    </div>
  );
}

interface EditableRateCellProps {
  rate: number | null;
  isLossComp: boolean;
  ariaLabel: string;
  onCommit: (nextRate: number | null, nextLossComp: boolean) => void;
  onInvalidInput?: (raw: string) => void;
  onNavigate?: (dir: 'next' | 'prev' | 'down') => void;
}

export function EditableRateCell({
  rate,
  isLossComp,
  ariaLabel,
  onCommit,
  onInvalidInput,
  onNavigate,
}: EditableRateCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rate === null ? '' : String(rate));
  const [lossCompDraft, setLossCompDraft] = useState(isLossComp);
  const composingRef = useRef(false);
  const committedRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(rate === null ? '' : String(rate));
      setLossCompDraft(isLossComp);
    }
  }, [rate, isLossComp, editing]);

  const finish = (
    shouldSave: boolean,
    nav?: 'next' | 'prev' | 'down',
    overrideLossComp?: boolean,
  ) => {
    if (committedRef.current) return;
    committedRef.current = true;
    setEditing(false);
    if (shouldSave) {
      const parsed = parseRateInput(draft, overrideLossComp ?? lossCompDraft);
      if (parsed.valid) {
        if (parsed.rate !== rate || parsed.isLossComp !== isLossComp) {
          onCommit(parsed.rate, parsed.isLossComp);
        }
      } else {
        setDraft(rate === null ? '' : String(rate));
        setLossCompDraft(isLossComp);
        onInvalidInput?.(draft);
      }
    } else {
      setDraft(rate === null ? '' : String(rate));
      setLossCompDraft(isLossComp);
    }
    if (nav && onNavigate) {
      onNavigate(nav);
    }
  };

  if (editing) {
    return (
      <div
        ref={wrapRef}
        className="cell-inner cell-editing"
        onBlur={(e) => {
          if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) {
            finish(true);
          }
        }}
      >
        <div className="inline-edit-wrap">
          <button
            type="button"
            className={`loss-comp-toggle-btn ${lossCompDraft ? 'active' : ''}`}
            title="切换是否为「亏损补」模式"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const next = !lossCompDraft;
              setLossCompDraft(next);
              if (next && !draft.trim()) {
                setDraft('0.5');
              }
            }}
          >
            补
          </button>
          <input
            className="inline-input inline-input-num"
            size={1}
            value={draft}
            placeholder="0.75%"
            autoFocus
            aria-label={ariaLabel}
            onChange={(e) => setDraft(e.target.value)}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onKeyDown={(e) => {
              if (composingRef.current) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                finish(true, 'down');
              } else if (e.key === 'Tab') {
                e.preventDefault();
                finish(true, e.shiftKey ? 'prev' : 'next');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                finish(false);
              }
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      className="cell-inner cell-editable tabular-nums"
      onClick={() => {
        committedRef.current = false;
        setDraft(rate === null ? '' : String(rate));
        setLossCompDraft(isLossComp);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          committedRef.current = false;
          setDraft(rate === null ? '' : String(rate));
          setLossCompDraft(isLossComp);
          setEditing(true);
        }
      }}
    >
      {rate === null ? (
        <span className="empty-hint">涨幅%</span>
      ) : isLossComp ? (
        <span className="loss-pill">亏损补 {formatRate(rate)}</span>
      ) : (
        <span>{formatRate(rate)}</span>
      )}
    </div>
  );
}
