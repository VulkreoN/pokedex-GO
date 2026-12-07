/**
 * Cosmic Birth Island atmosphere for the secret `deoxys` theme:
 * - Light twinkling starfield, rare diagonal meteors (accelerated in Speed forme), and soft DNA aura motes
 *   matching Light = Shiny (Gold/Emerald) and Dark = Normal (Coral/Cyan).
 * - Fleeting resonance ring & compact HUD pill when `data-deoxys-form` shifts between tabs or via the Meteorite selector.
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { playDeoxysPulse } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import { DEOXYS_FORM_META, resolveDeoxysForm, useDeoxysFormPref, useTeam, type DeoxysForm } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const STARS = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 29 + 7) % 92 + 4,
  top: (i * 41 + 11) % 78 + 8,
  size: i % 4 === 0 ? 3 : 2,
  dur: 3.6 + (i % 5) * 1.1,
  delay: (i * 1.35) % 6.5,
  tint: i % 5 === 0 ? 'core' : i % 3 === 0 ? 'b' : 'a',
}));

const MOTES = Array.from({ length: 6 }, (_, i) => ({
  left: (i * 37 + 10) % 86 + 7,
  size: 8 + (i % 3) * 3,
  dur: 12 + (i % 4) * 3,
  delay: (i * 2.4) % 14,
  dx: ((i % 5) - 2) * 20,
  tint: i % 3 === 0 ? 'core' : i % 2 === 0 ? 'b' : 'a',
}));

export function DeoxysAmbience() {
  const team = useTeam();
  const t = useT();
  const { dark } = useTheme();
  const { pathname } = useLocation();
  const pref = useDeoxysFormPref();
  const form = resolveDeoxysForm(pathname, pref);
  const prevForm = useRef<DeoxysForm | null>(null);
  const prevPath = useRef(pathname);
  const [pulseSeq, setPulseSeq] = useState(0);
  const [toast, setToast] = useState<{ form: DeoxysForm; visible: boolean }>({ form, visible: false });

  useEffect(() => {
    if (team !== 'deoxys') {
      prevForm.current = null;
      return;
    }
    if (prevForm.current === null) {
      prevForm.current = form;
      return;
    }
    if (prevForm.current === form) return;
    prevForm.current = form;
    if (prevPath.current !== pathname) playDeoxysPulse(form, 0.55);
    setPulseSeq((n) => n + 1);
    setToast({ form, visible: true });
    const hideId = window.setTimeout(() => {
      setToast((s) => ({ ...s, visible: false }));
    }, 1150);
    const waveId = window.setTimeout(() => {
      setPulseSeq(0);
    }, 600);
    return () => {
      window.clearTimeout(hideId);
      window.clearTimeout(waveId);
    };
  }, [team, form]);

  useEffect(() => {
    prevPath.current = pathname;
  }, [pathname]);

  if (team !== 'deoxys') return null;

  const colors = dark
    ? { a: '#fb923c', b: '#38bdf8', core: '#c084fc', hi: '#e0f2fe' }
    : { a: '#ca8a04', b: '#059669', core: '#9333ea', hi: '#fef9c3' };
  const meteorDur = form === 'speed' ? 7.5 : form === 'attack' ? 12 : 17;
  const meta = DEOXYS_FORM_META[toast.form];

  return (
    <>
      <div className="dx-amb" aria-hidden="true">
        {STARS.map((s, i) => (
          <span
            key={`st-${i}`}
            className="dx-star"
            style={{
              left: `${s.left}%`,
              top: `${s.top}%`,
              width: `${s.size}px`,
              height: `${s.size}px`,
              background: colors[s.tint as keyof typeof colors],
              ['--dur' as string]: `${s.dur}s`,
              ['--delay' as string]: `${-s.delay}s`,
            }}
          />
        ))}
        <span
          className="dx-meteor"
          style={{
            left: '78%',
            top: '18%',
            background: `linear-gradient(90deg, ${colors.hi}, ${colors.b} 45%, transparent)`,
            ['--ang' as string]: form === 'speed' ? '-20deg' : '-28deg',
            ['--dur' as string]: `${meteorDur}s`,
            ['--delay' as string]: '-4s',
          }}
        />
        <span
          className="dx-meteor"
          style={{
            left: '92%',
            top: '46%',
            background: `linear-gradient(90deg, ${colors.hi}, ${colors.a} 45%, transparent)`,
            ['--ang' as string]: form === 'speed' ? '-18deg' : '-26deg',
            ['--dur' as string]: `${meteorDur + 4.5}s`,
            ['--delay' as string]: '-11s',
          }}
        />
        {MOTES.map((m, i) => {
          const col = colors[m.tint as keyof typeof colors];
          return (
            <span
              key={`mt-${i}`}
              className="dx-mote"
              style={{
                left: `${m.left}%`,
                width: `${m.size}px`,
                height: `${m.size}px`,
                background: `radial-gradient(circle, ${colors.hi} 0%, ${col} 36%, transparent 74%)`,
                ['--dx' as string]: `${m.dx}px`,
                ['--dur' as string]: `${form === 'speed' ? m.dur * 0.65 : m.dur}s`,
                ['--delay' as string]: `${-m.delay}s`,
              }}
            />
          );
        })}
      </div>

      {pulseSeq > 0 && <span key={pulseSeq} className="dx-morph-wave" aria-hidden="true" />}

      <div className="dx-form-toast" data-visible={toast.visible ? 'true' : 'false'} aria-hidden="true">
        <img
          src={`/icons/team-deoxys-${toast.form}${dark ? '' : '-shiny'}.png`}
          alt=""
          className="h-7 w-7 object-contain"
        />
        <div className="min-w-0 pr-0.5">
          <p className="text-xs font-bold leading-tight text-ink">{t.deoxys_forms[toast.form]}</p>
          <p className="font-mono text-[10px] leading-tight text-ink-3">{meta.code}</p>
        </div>
        <span className="border-l border-line/70 pl-1.5 font-mono text-xs font-bold text-ink-2">
          {meta.symbol}
        </span>
      </div>
    </>
  );
}
