import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import styles from './SignaturePad.module.css';

export interface SignaturePadHandle {
  /** PNG data URL of the signature, downsized to at most 600x200 - null when nothing was drawn. */
  toDataUrl: () => string | null;
  clear: () => void;
}

const OUT_WIDTH = 600;
const OUT_HEIGHT = 200;

/**
 * Finger / mouse / pen signature box (pointer events, so it works on phones). The stroke is drawn
 * at device resolution and exported downsized, so the PNG stays a few KB.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, { placeholder?: string; onChange?: (hasInk: boolean) => void }>(function SignaturePad(
  { placeholder = 'Firma aquí con el dedo o el mouse', onChange },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f2b46';
  }, []);

  useEffect(() => {
    setup();
  }, [setup]);

  const mark = (value: boolean) => {
    setHasInk(value);
    onChange?.(value);
  };

  useImperativeHandle(ref, () => ({
    toDataUrl() {
      const canvas = canvasRef.current;
      if (!canvas || !hasInk) return null;
      const out = document.createElement('canvas');
      const scale = Math.min(1, OUT_WIDTH / canvas.width, OUT_HEIGHT / canvas.height);
      out.width = Math.round(canvas.width * scale);
      out.height = Math.round(canvas.height * scale);
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      // White background - a transparent PNG renders black-on-black in some viewers.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(canvas, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    },
    clear() {
      setup();
      mark(false);
    },
  }));

  function point(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  return (
    <div className={styles.wrap}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        aria-label="Área de firma"
        onPointerDown={(event) => {
          const ctx = event.currentTarget.getContext('2d');
          if (!ctx) return;
          drawing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          const [x, y] = point(event);
          ctx.beginPath();
          ctx.moveTo(x, y);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const ctx = event.currentTarget.getContext('2d');
          if (!ctx) return;
          const [x, y] = point(event);
          ctx.lineTo(x, y);
          ctx.stroke();
          if (!hasInk) mark(true);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        onPointerCancel={() => {
          drawing.current = false;
        }}
      />
      {!hasInk ? <span className={styles.placeholder}>{placeholder}</span> : null}
    </div>
  );
});
