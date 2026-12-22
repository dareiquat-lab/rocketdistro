"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { Upload, Check, Trash2, Pencil, ImageIcon, ExternalLink, Rocket, X, AlertTriangle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { BannerFrame } from "@/components/storefront/BannerFrame";
import { BANNER_CONTENT_TYPES, BANNER_MAX_BYTES } from "@/lib/storefront";
import type { BannerPosition, StorefrontBanner } from "@/lib/db";

const RECOMMENDED = { width: 2400, height: 800 };
const POSITIONS: { value: BannerPosition; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "center", label: "Center" },
  { value: "bottom", label: "Bottom" },
];

interface Draft {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  alt_text: string;
  link_url: string;
  object_position: BannerPosition;
}

function readDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = url;
  });
}

function sizeWarnings(width: number, height: number): string[] {
  const warnings: string[] = [];
  if (width < 1600) warnings.push(`Image is ${width}px wide; it may look blurry on large screens. ${RECOMMENDED.width}px or wider is recommended.`);
  const ratio = width / height;
  if (ratio < 2 || ratio > 4) warnings.push(`Image ratio is ${ratio.toFixed(1)}:1. The banner shows at 3:1 on desktop and 2:1 on phones, so parts will be cropped. Check the preview and adjust the focus.`);
  return warnings;
}

function PositionPicker({ value, onChange }: { value: BannerPosition; onChange: (v: BannerPosition) => void }) {
  return (
    <div className="inline-flex rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
      {POSITIONS.map(p => (
        <button
          key={p.value}
          type="button"
          onClick={() => onChange(p.value)}
          className="px-3 py-1.5 text-xs font-medium"
          style={{
            background: value === p.value ? "var(--accent)" : "var(--surface)",
            color: value === p.value ? "var(--accent-fg, white)" : "var(--text-muted)",
          }}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function BannerFields({
  alt, link, position, onAlt, onLink, onPosition,
}: {
  alt: string; link: string; position: BannerPosition;
  onAlt: (v: string) => void; onLink: (v: string) => void; onPosition: (v: BannerPosition) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label">Description (for accessibility)</label>
        <input className="input-field w-full" value={alt} maxLength={200} onChange={e => onAlt(e.target.value)} placeholder="e.g. Holiday sale, 20% off all brands" />
      </div>
      <div>
        <label className="label">Link when clicked (optional)</label>
        <input className="input-field w-full" value={link} onChange={e => onLink(e.target.value)} placeholder="/products or https://…" />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Focus (which part stays visible when cropped)</label>
        <PositionPicker value={position} onChange={onPosition} />
      </div>
    </div>
  );
}

export function StorefrontClient() {
  const [banners, setBanners] = useState<StorefrontBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | "default" | null>(null);
  const [editing, setEditing] = useState<StorefrontBanner | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const active = banners.find(b => b.is_active) ?? null;

  const load = async () => {
    const res = await fetch("/api/admin/storefront/banners");
    if (res.ok) setBanners((await res.json()).banners ?? []);
    else setError("Couldn't load banners.");
    setLoading(false);
  };

  useEffect(() => { load(); }, []);
  // Free the local preview only when the chosen file changes (not on every field edit)
  const previewUrl = draft?.previewUrl;
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(""), 4000); };

  const pickFile = async (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (!BANNER_CONTENT_TYPES.includes(file.type)) { setError("Please choose a JPG, PNG, WebP, or AVIF image."); return; }
    if (file.size > BANNER_MAX_BYTES) { setError(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${BANNER_MAX_BYTES / 1048576} MB.`); return; }
    const previewUrl = URL.createObjectURL(file);
    try {
      const { width, height } = await readDimensions(previewUrl);
      setDraft({ file, previewUrl, width, height, alt_text: "", link_url: "", object_position: "center" });
    } catch {
      URL.revokeObjectURL(previewUrl);
      setError("That image couldn't be read. Try exporting it again as JPG or PNG.");
    }
  };

  const submitDraft = async (activate: boolean) => {
    if (!draft) return;
    setError("");
    setProgress(0);
    try {
      const ext = draft.file.name.split(".").pop()?.toLowerCase() || "jpg";
      const blob = await upload(`banners/banner.${ext}`, draft.file, {
        access: "public",
        handleUploadUrl: "/api/admin/storefront/banner-upload",
        contentType: draft.file.type,
        onUploadProgress: ({ percentage }) => setProgress(Math.round(percentage)),
      });
      const res = await fetch("/api/admin/storefront/banners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_url: blob.url,
          alt_text: draft.alt_text,
          link_url: draft.link_url,
          object_position: draft.object_position,
          activate,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Save failed");
      setDraft(null);
      if (fileRef.current) fileRef.current.value = "";
      await load();
      flash(activate ? "Banner is live on the homepage." : "Banner saved to your library.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Please try again.");
    } finally {
      setProgress(null);
    }
  };

  const makeActive = async (id: number | null) => {
    setBusyId(id ?? "default");
    setError("");
    try {
      const res = await fetch("/api/admin/storefront/active", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error();
      await load();
      flash(id === null ? "Default banner restored." : "Banner is live on the homepage.");
    } catch {
      setError("Couldn't switch banners. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (b: StorefrontBanner) => {
    const msg = b.is_active
      ? "This banner is live. Deleting it will switch the homepage back to the default banner. Delete it?"
      : "Delete this banner? This cannot be undone.";
    if (!confirm(msg)) return;
    setBusyId(b.id);
    try {
      const res = await fetch(`/api/admin/storefront/banners/${b.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      await load();
      flash(b.is_active ? "Banner deleted. The default banner is live again." : "Banner deleted.");
    } catch {
      setError("Couldn't delete that banner.");
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusyId(editing.id);
    try {
      const res = await fetch(`/api/admin/storefront/banners/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alt_text: editing.alt_text, link_url: editing.link_url ?? "", object_position: editing.object_position }),
      });
      if (!res.ok) throw new Error();
      setEditing(null);
      await load();
      flash("Banner updated.");
    } catch {
      setError("Couldn't save changes.");
    } finally {
      setBusyId(null);
    }
  };

  const uploading = progress !== null;

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      {(error || notice) && (
        <div
          className="rounded-lg px-4 py-3 text-sm flex items-center justify-between gap-3"
          style={{
            background: error ? "rgba(239,68,68,0.08)" : "rgba(22,163,74,0.08)",
            color: error ? "var(--danger, #ef4444)" : "var(--success)",
            border: `1px solid ${error ? "rgba(239,68,68,0.25)" : "rgba(22,163,74,0.25)"}`,
          }}
        >
          <span>{error || notice}</span>
          <button onClick={() => { setError(""); setNotice(""); }} className="hover:opacity-70"><X size={14} /></button>
        </div>
      )}

      {/* Currently live */}
      <section className="card space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold" style={{ color: "var(--text)" }}>Homepage banner</h2>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>What customers see at the top of the storefront right now.</p>
          </div>
          <a href="/" target="_blank" rel="noopener noreferrer" className="btn-secondary py-1.5 px-3 text-xs">
            <ExternalLink size={13} /> View storefront
          </a>
        </div>
        <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
          {loading ? (
            <div className="aspect-[3/1] animate-pulse" style={{ background: "var(--muted)" }} />
          ) : active ? (
            <BannerFrame src={active.image_url} alt={active.alt_text} position={active.object_position} />
          ) : (
            <DefaultBannerThumb />
          )}
        </div>
      </section>

      {/* Upload */}
      <section className="card space-y-4">
        <div>
          <h2 className="font-semibold" style={{ color: "var(--text)" }}>Upload a new banner</h2>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Best size: {RECOMMENDED.width} × {RECOMMENDED.height}px (3:1). JPG, PNG, WebP or AVIF, up to {BANNER_MAX_BYTES / 1048576} MB.
            Keep text and logos near the middle; phones show a taller 2:1 crop.
          </p>
        </div>

        {!draft ? (
          <label
            className="flex flex-col items-center justify-center gap-2 py-10 rounded-xl cursor-pointer hover:opacity-80 transition-opacity"
            style={{ border: "2px dashed var(--border)", background: "var(--muted)" }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}
          >
            <Upload size={24} style={{ color: "var(--text-dim)" }} />
            <span className="text-sm font-medium" style={{ color: "var(--text)" }}>Click to choose an image, or drop it here</span>
            <input ref={fileRef} type="file" accept={BANNER_CONTENT_TYPES.join(",")} className="hidden" onChange={e => pickFile(e.target.files?.[0])} />
          </label>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[2fr_1fr] items-start">
              <div className="space-y-1">
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Desktop preview</p>
                <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
                  <BannerFrame src={draft.previewUrl} alt={draft.alt_text} position={draft.object_position} unoptimized />
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Phone preview</p>
                <div className="rounded-xl overflow-hidden max-w-[220px]" style={{ border: "1px solid var(--border)" }}>
                  <BannerFrame src={draft.previewUrl} alt="" position={draft.object_position} unoptimized forceRatio="2/1" />
                </div>
              </div>
            </div>

            {sizeWarnings(draft.width, draft.height).map(w => (
              <p key={w} className="text-xs flex items-start gap-1.5" style={{ color: "var(--warning, #d97706)" }}>
                <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" /> {w}
              </p>
            ))}

            <BannerFields
              alt={draft.alt_text} link={draft.link_url} position={draft.object_position}
              onAlt={v => setDraft({ ...draft, alt_text: v })}
              onLink={v => setDraft({ ...draft, link_url: v })}
              onPosition={v => setDraft({ ...draft, object_position: v })}
            />

            {uploading && (
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--muted)" }}>
                <div className="h-full transition-all" style={{ width: `${progress}%`, background: "var(--accent)" }} />
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={uploading} onClick={() => submitDraft(true)}>
                <Check size={14} /> {uploading ? `Uploading… ${progress}%` : "Upload & make live"}
              </button>
              <button className="btn-secondary" disabled={uploading} onClick={() => submitDraft(false)}>
                Save for later
              </button>
              <button className="btn-secondary" disabled={uploading} onClick={() => { setDraft(null); if (fileRef.current) fileRef.current.value = ""; }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Library */}
      <section className="card space-y-4">
        <div>
          <h2 className="font-semibold" style={{ color: "var(--text)" }}>Banner library</h2>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Switch between any saved banner, or go back to the default at any time.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Built-in default */}
          <LibraryCard
            live={!loading && !active}
            title="Default banner"
            subtitle="Built-in Rocket Distro hero"
            thumb={<DefaultBannerThumb compact />}
            actions={
              active && (
                <button className="btn-secondary py-1.5 px-3 text-xs" disabled={busyId !== null} onClick={() => makeActive(null)}>
                  {busyId === "default" ? "Switching…" : "Use default"}
                </button>
              )
            }
          />

          {banners.map(b => (
            <LibraryCard
              key={b.id}
              live={b.is_active}
              title={b.alt_text || "Untitled banner"}
              subtitle={`Uploaded ${formatDistanceToNow(new Date(b.created_at), { addSuffix: true })}${b.link_url ? ` · links to ${b.link_url}` : ""}`}
              thumb={<BannerFrame src={b.image_url} alt={b.alt_text} position={b.object_position} />}
              actions={
                <>
                  {!b.is_active && (
                    <button className="btn-primary py-1.5 px-3 text-xs" disabled={busyId !== null} onClick={() => makeActive(b.id)}>
                      {busyId === b.id ? "Switching…" : "Make live"}
                    </button>
                  )}
                  <button className="btn-secondary py-1.5 px-3 text-xs" disabled={busyId !== null} onClick={() => setEditing({ ...b })}>
                    <Pencil size={12} /> Edit
                  </button>
                  <button className="btn-danger py-1.5 px-3 text-xs" disabled={busyId !== null} onClick={() => remove(b)} title="Delete banner">
                    <Trash2 size={12} />
                  </button>
                </>
              }
            />
          ))}
        </div>

        {!loading && banners.length === 0 && (
          <p className="text-xs flex items-center gap-1.5" style={{ color: "var(--text-dim)" }}>
            <ImageIcon size={13} /> No custom banners yet. Upload one above.
          </p>
        )}
      </section>

      {/* Edit modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="card w-full max-w-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold" style={{ color: "var(--text)" }}>Edit banner</h3>
              <button onClick={() => setEditing(null)} className="hover:opacity-70" style={{ color: "var(--text-muted)" }}><X size={18} /></button>
            </div>
            <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
              <BannerFrame src={editing.image_url} alt={editing.alt_text} position={editing.object_position} />
            </div>
            <BannerFields
              alt={editing.alt_text} link={editing.link_url ?? ""} position={editing.object_position}
              onAlt={v => setEditing({ ...editing, alt_text: v })}
              onLink={v => setEditing({ ...editing, link_url: v })}
              onPosition={v => setEditing({ ...editing, object_position: v })}
            />
            <p className="text-xs" style={{ color: "var(--text-dim)" }}>To change the image itself, upload a new banner. Your old one stays in the library.</p>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn-primary" disabled={busyId !== null} onClick={saveEdit}>
                {busyId === editing.id ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LibraryCard({ live, title, subtitle, thumb, actions }: {
  live: boolean; title: string; subtitle: string; thumb: React.ReactNode; actions?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl overflow-hidden flex flex-col" style={{ border: `1px solid ${live ? "var(--accent)" : "var(--border)"}` }}>
      <div className="relative">
        {thumb}
        {live && (
          <span className="absolute top-2 left-2 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full" style={{ background: "var(--success)", color: "white" }}>
            Live
          </span>
        )}
      </div>
      <div className="p-3 flex items-center justify-between gap-2 flex-1" style={{ background: "var(--surface)" }}>
        <div className="min-w-0">
          <p className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{title}</p>
          <p className="text-xs truncate" style={{ color: "var(--text-dim)" }}>{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">{actions}</div>
      </div>
    </div>
  );
}

/** Lightweight stand-in for the default hero (the real one renders on the storefront). */
function DefaultBannerThumb({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`relative w-full ${compact ? "aspect-[2/1] md:aspect-[3/1]" : "aspect-[3/1]"} flex items-center justify-between px-[6%] overflow-hidden`} style={{ background: "var(--surface)" }}>
      <div>
        <p className={`${compact ? "text-sm" : "text-xl md:text-3xl"} font-black leading-tight`} style={{ color: "var(--text)" }}>
          <span style={{ color: "var(--accent)" }}>ROCKET</span> DISTRO WHOLESALE
        </p>
        {!compact && <p className="text-xs md:text-sm mt-2" style={{ color: "var(--text-muted)" }}>Default banner is live</p>}
      </div>
      <Rocket size={compact ? 40 : 90} strokeWidth={0.75} style={{ color: "var(--text-dim)" }} />
    </div>
  );
}
