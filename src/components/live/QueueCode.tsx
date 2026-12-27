"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";

// Both QR payloads are generated locally. The patient payload is only an ID.
export function QueueCode({ value, label }: { value: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void import("qrcode")
      .then(async ({ default: qr }) => {
        if (cancelled || !canvas.current) return;
        await qr.toCanvas(canvas.current, value, {
          width: 226,
          margin: 4,
          errorCorrectionLevel: "M",
          color: { dark: "#202136", light: "#ffffff" },
        });
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [value]);
  return error ? (
    <p className="t-cap text-ink2">Use the code below.</p>
  ) : (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      className="mx-auto aspect-square max-w-full rounded-2xl"
    />
  );
}

async function decode(
  source: CanvasImageSource,
  width: number,
  height: number,
) {
  if (!width || !height) return null;
  const canvas = document.createElement("canvas"),
    scale = Math.min(1, 960 / Math.max(width, height));
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { default: read } = await import("jsqr");
  return read(data.data, data.width, data.height)?.data ?? null;
}

export function ScanCode({
  label,
  onRead,
  disabled = false,
}: {
  label: string;
  onRead: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    [reading, setReading] = useState(false);
  const video = useRef<HTMLVideoElement>(null),
    read = useRef(onRead);
  const input = useId();
  useEffect(() => {
    read.current = onRead;
  }, [onRead]);
  useEffect(() => {
    if (!open || disabled) return;
    let stop = false,
      stream: MediaStream | undefined,
      timer: ReturnType<typeof setTimeout> | undefined;
    function close() {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    }
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
          },
        });
        const el = video.current;
        if (stop || !el) {
          close();
          return;
        }
        el.srcObject = stream;
        await el.play();
        async function scan() {
          if (stop || !el) return;
          try {
            const value = await decode(el, el.videoWidth, el.videoHeight);
            if (stop) return;
            if (value) {
              close();
              setOpen(false);
              read.current(value);
              return;
            }
            timer = setTimeout(scan, 240);
          } catch {
            if (stop) return;
            close();
            setOpen(false);
            setError(
              "Couldn’t read the image. Try a saved QR or type the code.",
            );
          }
        }
        void scan();
      } catch {
        if (stop) return;
        close();
        setOpen(false);
        setError(
          "Camera unavailable. Allow camera access, use a saved QR or type the code.",
        );
      }
    }
    const hide = () => {
      if (document.hidden) {
        close();
        setOpen(false);
      }
    };
    document.addEventListener("visibilitychange", hide);
    void start();
    return () => {
      close();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open, disabled]);
  async function fromFile(file?: File) {
    if (!file) return;
    setError("");
    setReading(true);
    try {
      if (
        !["image/png", "image/webp", "image/jpeg"].includes(file.type) ||
        file.size > 8 * 1024 * 1024
      )
        throw Error();
      const image = await createImageBitmap(file);
      try {
        const value = await decode(image, image.width, image.height);
        if (!value) throw Error();
        onRead(value);
      } finally {
        image.close();
      }
    } catch {
      setError("Use a clear PNG, JPG or WebP of the QR, up to 8 MB.");
    } finally {
      setReading(false);
    }
  }
  return (
    <div>
      {open ? (
        <div className="relative overflow-hidden rounded-2xl bg-ink">
          <video
            ref={video}
            muted
            playsInline
            aria-label="QR camera"
            className="aspect-video w-full object-contain"
          />
          <button
            type="button"
            aria-label="Close camera"
            onClick={() => setOpen(false)}
            className="absolute top-2 right-2 rounded-full bg-white p-3 text-ink"
          >
            <X size={20} />
          </button>
          <p className="t-cap p-3 text-center text-white">
            Hold the QR still inside the frame
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary inline-flex min-h-11 flex-1 items-center justify-center gap-2 disabled:opacity-60"
            disabled={disabled || reading}
            onClick={() => {
              setError("");
              setOpen(true);
            }}
          >
            <Camera aria-hidden size={18} />
            {label}
          </button>
          <label
            htmlFor={input}
            className="relative inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-sunk px-3 text-[13px] font-semibold text-ink2 focus-within:ring-2 focus-within:ring-peri"
          >
            <ImagePlus aria-hidden size={17} />
            {reading ? "Reading…" : "QR image"}
            <input
              id={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled || reading}
              className="sr-only"
              onChange={(e) => {
                void fromFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="t-cap mt-2 text-coral">
          {error}
        </p>
      )}
    </div>
  );
}
