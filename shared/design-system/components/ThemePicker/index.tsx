'use client';

import { useEffect, useRef, useState } from 'react';
import {
  THEME_STORAGE_KEY,
  TRUSTLON_THEMES,
  trustlonThemeFontsUrl,
  type TrustlonThemeSlug,
} from '../../themes';

type Choice = TrustlonThemeSlug | 'default';

const SWATCH: Record<Choice, [string, string, string]> = {
  default: ['#1E2A5E', '#0F766E', '#E8A33D'],
  'forest-ledger': ['#1F4D3A', '#F5F3EC', '#C08A2E'],
  'clay-linen': ['#A4462A', '#F6EFE6', '#3D6B5A'],
  'coastal-calm': ['#0E5A66', '#F1F5F4', '#E07A5F'],
  'midnight-grove': ['#0F1513', '#7ED3A7', '#E8B86A'],
  'trustlon-evolved': ['#1E2A5E', '#F8F7F5', '#E8A33D'],
};

function apply(choice: Choice) {
  const root = document.documentElement;
  if (choice === 'default') root.removeAttribute('data-trustlon-theme');
  else root.setAttribute('data-trustlon-theme', choice);
  let link = document.getElementById('tl-design-theme-fonts') as HTMLLinkElement | null;
  if (choice === 'default') {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'tl-design-theme-fonts';
    document.head.appendChild(link);
  }
  link.href = trustlonThemeFontsUrl(choice);
}

/**
 * Floating "Theme" button for reviewing the five design themes on the real apps. The choice is
 * kept per browser and carried to the other Trustlon apps (links to carryTo get ?theme=).
 */
export interface UiStyleOption {
  slug: string;
  name: string;
  note: string;
  fonts: string;
}

const UI_KEY = 'trustlon.ui';

function applyUi(slug: string, styles: readonly UiStyleOption[]) {
  const root = document.documentElement;
  const style = styles.find((s) => s.slug === slug);
  let link = document.getElementById('tl-ui-fonts') as HTMLLinkElement | null;
  if (!style) {
    root.removeAttribute('data-ui-style');
    link?.remove();
    return;
  }
  root.setAttribute('data-ui-style', style.slug);
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'tl-ui-fonts';
    document.head.appendChild(link);
  }
  link.href = `https://fonts.googleapis.com/css2?${style.fonts}&display=swap`;
}

export function ThemePicker({
  carryTo = [],
  uiStyles,
}: {
  carryTo?: string[];
  /** Optional UI styles (shape, type and motion) offered under the colour themes. */
  uiStyles?: readonly UiStyleOption[];
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<Choice>('default');
  const [ui, setUi] = useState('default');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const attr = document.documentElement.getAttribute('data-trustlon-theme');
    setCurrent(attr && attr in TRUSTLON_THEMES ? (attr as Choice) : 'default');
    setUi(document.documentElement.getAttribute('data-ui-style') ?? 'default');
  }, []);

  useEffect(() => {
    const origins = carryTo
      .map((u) => {
        try {
          return new URL(u).origin;
        } catch {
          return '';
        }
      })
      .filter(Boolean);
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a');
      if (!a?.href) return;
      const theme = document.documentElement.getAttribute('data-trustlon-theme') ?? 'default';
      const url = new URL(a.href);
      if (url.origin === location.origin || !origins.includes(url.origin)) return;
      url.searchParams.set('theme', theme);
      const style = document.documentElement.getAttribute('data-ui-style');
      if (style) url.searchParams.set('ui', style);
      a.href = url.toString();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [carryTo]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const choose = (choice: Choice) => {
    apply(choice);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    } catch {
      /* private mode: the theme still applies to this page */
    }
    setCurrent(choice);
    setOpen(false);
  };

  const chooseUi = (slug: string) => {
    applyUi(slug, uiStyles ?? []);
    try {
      localStorage.setItem(UI_KEY, slug);
    } catch {
      /* private mode */
    }
    setUi(slug);
  };

  const choices: Array<[Choice, string]> = [
    ['default', 'Current look'],
    ...Object.entries(TRUSTLON_THEMES).map(
      ([slug, t], i) => [slug as Choice, `0${i + 1} ${t.name}`] as [Choice, string],
    ),
  ];

  return (
    <div
      ref={box}
      style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 2147483000, fontFamily: 'system-ui, sans-serif' }}
    >
      {open && (
        <div
          role="menu"
          aria-label="Design theme"
          style={{
            marginBottom: 8,
            width: 272,
            maxHeight: 'calc(100dvh - 96px)',
            overflowY: 'auto',
            background: '#FFFFFF',
            color: '#1A1B2E',
            border: '1px solid #E6E3DE',
            borderRadius: 14,
            boxShadow: '0 12px 32px rgba(14,19,48,.18)',
            padding: 6,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: '#5F5B58', padding: '6px 10px' }}>Design theme</div>
          {choices.map(([slug, label]) => (
            <button
              key={slug}
              type="button"
              role="menuitemradio"
              aria-checked={current === slug}
              onClick={() => choose(slug)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                width: '100%',
                minHeight: 44,
                padding: '8px 10px',
                border: 0,
                borderRadius: 10,
                background: current === slug ? '#F3F4FA' : 'transparent',
                color: 'inherit',
                font: 'inherit',
                fontSize: 14,
                fontWeight: current === slug ? 600 : 500,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span aria-hidden="true" style={{ display: 'flex', borderRadius: 6, overflow: 'hidden', border: '1px solid #E6E3DE' }}>
                {SWATCH[slug].map((c) => (
                  <span key={c} style={{ width: 10, height: 20, background: c }} />
                ))}
              </span>
              <span style={{ flex: 1 }}>{label}</span>
              {current === slug && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          {uiStyles && uiStyles.length > 0 && (
            <>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#5F5B58', padding: '10px 10px 6px', borderTop: '1px solid #E6E3DE', marginTop: 6 }}>
                UI style
              </div>
              {[{ slug: 'default', name: 'Current UI', note: 'Today’s shapes and motion', fonts: '' }, ...uiStyles].map((style) => (
                <button
                  key={style.slug}
                  type="button"
                  role="menuitemradio"
                  aria-checked={ui === style.slug}
                  onClick={() => chooseUi(style.slug)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    width: '100%',
                    minHeight: 44,
                    padding: '8px 10px',
                    border: 0,
                    borderRadius: 10,
                    background: ui === style.slug ? '#F3F4FA' : 'transparent',
                    color: 'inherit',
                    font: 'inherit',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: ui === style.slug ? 600 : 500 }}>
                    {style.name} {ui === style.slug && <span aria-hidden="true">✓</span>}
                  </span>
                  <span style={{ fontSize: 12, color: '#5F5B58' }}>{style.note}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minHeight: 44,
          padding: '0 16px',
          border: '1px solid #E6E3DE',
          borderRadius: 999,
          background: '#FFFFFF',
          color: '#1A1B2E',
          fontSize: 14,
          fontWeight: 600,
          boxShadow: '0 6px 18px rgba(14,19,48,.16)',
          cursor: 'pointer',
        }}
      >
        <span aria-hidden="true" style={{ display: 'flex', borderRadius: 6, overflow: 'hidden' }}>
          {SWATCH[current].map((c) => (
            <span key={c} style={{ width: 8, height: 16, background: c }} />
          ))}
        </span>
        {uiStyles ? 'Theme & UI' : 'Theme'}
      </button>
    </div>
  );
}
