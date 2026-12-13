import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  IMAGE_RESOLUTION_TIERS,
  IMAGE_STYLE_PRESETS,
  buildEngineeredImagePrompt,
  formatTimestampTime,
  getResolutionConstraints,
  getStylePreset,
} from '../utils/beaconnLogic';
import type {
  GeneratedImageRecord,
  ImageAspectRatio,
  ImageResolutionTier,
} from '../types';

interface ImageGenerationViewProps {
  token: string;
  refreshKey?: number;
}

export function ImageGenerationView({ token, refreshKey = 0 }: ImageGenerationViewProps) {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [style, setStyle] = useState<string>(IMAGE_STYLE_PRESETS[0].name);
  const [resolutionTier, setResolutionTier] =
    useState<ImageResolutionTier>('1536px');
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [images, setImages] = useState<GeneratedImageRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeStylePreset = useMemo(() => getStylePreset(style), [style]);
  const activeResolution = useMemo(
    () => getResolutionConstraints(aspectRatio, resolutionTier),
    [aspectRatio, resolutionTier]
  );

  const livePreview = useMemo(
    () =>
      buildEngineeredImagePrompt({
        prompt: prompt.trim() || 'Your visual concept',
        style,
        aspectRatio,
        resolutionTier,
      }),
    [prompt, style, aspectRatio, resolutionTier]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/images', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data.images)) {
          setImages(data.images);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, refreshKey]);

  const runGeneration = async (
    targetPrompt: string,
    targetRatio: ImageAspectRatio,
    targetStyle: string,
    targetResolutionTier: ImageResolutionTier
  ) => {
    const trimmed = targetPrompt.trim();
    if (!trimmed || isGenerating) return;

    setErrorMsg(null);
    setIsGenerating(true);

    const engineered = buildEngineeredImagePrompt({
      prompt: trimmed,
      style: targetStyle,
      aspectRatio: targetRatio,
      resolutionTier: targetResolutionTier,
    });

    try {
      const res = await fetch('/api/images/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: trimmed,
          engineeredPrompt: engineered.engineeredPrompt,
          style: engineered.styleName,
          styleDescriptor: engineered.styleDescriptor,
          aspectRatio: targetRatio,
          resolution: engineered.resolution,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Image generation failed.');
      }
      if (data.image) {
        setImages((prev) => [data.image, ...prev]);
        setPrompt('');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to generate image right now.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await runGeneration(prompt, aspectRatio, style, resolutionTier);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full">
      <header className="px-6 sm:px-8 pt-6 pb-4 border-b border-white/8 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
              Image Generation Studio
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Engineered vector artwork with calibrated style descriptors and explicit canvas resolution constraints.
            </p>
          </div>
          <p className="text-xs font-mono tabular-nums text-indigo-300/90 shrink-0">
            Target Canvas: {activeResolution.label}px · {aspectRatio}
          </p>
        </div>
      </header>

      {/* Gallery Area */}
      <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-6 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3 text-sm"
          >
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((n) => (
              <div
                key={n}
                className="aspect-square rounded-2xl bg-[#13172B] border border-white/8 animate-pulse"
              />
            ))}
          </div>
        ) : images.length === 0 && !isGenerating ? (
          <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-[#13172B] border border-white/10 flex items-center justify-center mb-4">
              <ImageIcon className="w-6 h-6 text-indigo-400" />
            </div>
            <h2 className="text-lg font-medium text-white">No generated images yet</h2>
            <p className="mt-1.5 text-sm text-slate-400">
              Choose a visual style, aspect ratio, and target resolution below to generate high-precision artwork.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {isGenerating && (
              <div className="aspect-square rounded-2xl bg-[#13172B] border border-indigo-500/35 flex flex-col items-center justify-center gap-3 p-6">
                <Loader2 className="w-7 h-7 animate-spin text-indigo-400" />
                <p className="text-sm text-slate-300 text-center">
                  Rendering {style.toLowerCase()} ({activeResolution.label}px)...
                </p>
              </div>
            )}
            {images.map((img) => {
              const ext = img.imageUrl.startsWith('data:image/svg+xml') ? 'svg' : 'png';
              const metaDetails = [
                img.aspectRatio,
                img.resolution ? `${img.resolution}px` : null,
                formatTimestampTime(img.createdAt),
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <article
                  key={img.id}
                  className="bg-[#13172B] border border-white/10 rounded-2xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-square bg-[#0B0D18] overflow-hidden flex items-center justify-center p-2">
                    <img
                      src={img.imageUrl}
                      alt={img.prompt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain rounded-lg"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm text-slate-200 line-clamp-2">{img.prompt}</p>
                      {img.style && (
                        <p className="mt-1 text-xs text-slate-400 truncate">{img.style}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
                      <span className="truncate">{metaDetails}</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            runGeneration(
                              img.prompt,
                              img.aspectRatio,
                              img.style || style,
                              img.resolutionTier || resolutionTier
                            )
                          }
                          disabled={isGenerating}
                          aria-label={`Regenerate '${img.prompt}'`}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                        <a
                          href={img.imageUrl}
                          download={`beaconn-${img.id}.${ext}`}
                          aria-label={`Download image for '${img.prompt}'`}
                          className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Width Image Generation Bar */}
      <div className="w-full px-6 sm:px-8 pb-5 pt-3 border-t border-white/8 bg-[#0B0D18]/95 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span className="truncate">
              <strong className="font-medium text-slate-200">{activeStylePreset.name}:</strong>{' '}
              {activeStylePreset.summary}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowPromptPreview((prev) => !prev)}
            aria-expanded={showPromptPreview}
            aria-controls="engineered-prompt-preview"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 transition-colors cursor-pointer shrink-0"
          >
            <span>{showPromptPreview ? 'Hide Engineered Prompt' : 'Inspect Engineered Prompt'}</span>
            {showPromptPreview ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showPromptPreview && (
          <div
            id="engineered-prompt-preview"
            className="max-h-32 overflow-y-auto bg-[#101426] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-slate-300 font-mono leading-relaxed whitespace-pre-line"
          >
            {livePreview.engineeredPrompt}
          </div>
        )}

        <form
          onSubmit={handleGenerate}
          className="w-full flex flex-col xl:flex-row items-stretch xl:items-center gap-2.5 bg-[#14182D] border border-white/14 focus-within:border-indigo-500/70 rounded-2xl p-2.5 shadow-lg"
        >
          <label htmlFor="image-gen-prompt" className="sr-only">
            Image generation prompt
          </label>
          <input
            id="image-gen-prompt"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe an image to generate..."
            className="flex-1 min-w-[200px] bg-transparent px-3 py-2 text-[15px] text-white placeholder:text-slate-400 focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
            <label htmlFor="image-style-select" className="sr-only">
              Visual style
            </label>
            <select
              id="image-style-select"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="bg-[#0B0D18] border border-white/12 text-slate-200 text-xs font-medium rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
            >
              {IMAGE_STYLE_PRESETS.map((preset) => (
                <option key={preset.name} value={preset.name}>
                  {preset.name}
                </option>
              ))}
            </select>

            <label htmlFor="image-resolution-select" className="sr-only">
              Resolution constraint
            </label>
            <select
              id="image-resolution-select"
              value={resolutionTier}
              onChange={(e) =>
                setResolutionTier(e.target.value as ImageResolutionTier)
              }
              className="bg-[#0B0D18] border border-white/12 text-slate-200 text-xs font-medium rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
            >
              {IMAGE_RESOLUTION_TIERS.map((tierOpt) => (
                <option key={tierOpt.tier} value={tierOpt.tier}>
                  {tierOpt.shortLabel}
                </option>
              ))}
            </select>

            <label htmlFor="image-aspect-select" className="sr-only">
              Aspect ratio
            </label>
            <select
              id="image-aspect-select"
              value={aspectRatio}
              onChange={(e) =>
                setAspectRatio(e.target.value as ImageAspectRatio)
              }
              className="bg-[#0B0D18] border border-white/12 text-slate-200 text-xs font-medium rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
            >
              <option value="1:1">1:1 Square</option>
              <option value="16:9">16:9 Wide</option>
              <option value="4:3">4:3 Standard</option>
              <option value="3:4">3:4 Portrait</option>
            </select>

            <button
              type="submit"
              disabled={!prompt.trim() || isGenerating}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-medium rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
              <span>Generate Image</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
