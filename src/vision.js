// Pictures for /teto: check the file Discord gives us, download it, and hand it to a model that can see.
import { runModel } from "./ai.js";
import { readyApis } from "./providers.js";

/** The models that look at pictures (gpt-oss can't): VISION_MODEL first, then free Llama 4 Scout as backup. */
export const DEFAULT_VISION = "claude-haiku-5-5";
export const VISION_BACKUP = "@cf/meta/llama-4-scout-17b-16e-instruct";
export const visionModel = (env) => env.VISION_MODEL || DEFAULT_VISION;
export const visionModels = (env) => [...new Set([
  ...(env.AI_APIS ? readyApis(env).filter((a) => a.pictures).map((a) => a.model) : [visionModel(env)]), VISION_BACKUP,
])];

const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Check an attachment from Discord ({ url, content_type, size, filename }).
 * Returns { url, type, name } or { error } in plain words.
 */
export function pickImage(att) {
  if (!att?.url) return { error: "I couldn't find the picture you sent." };
  const type = String(att.content_type || "").split(";")[0].trim().toLowerCase()
    || ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" })[String(att.filename || "").split(".").pop().toLowerCase()] || "";
  if (!TYPES.includes(type)) return { error: "I can only look at pictures (PNG, JPG, WEBP or GIF)." };
  if (att.size > MAX_BYTES) return { error: `That picture is too big (${(att.size / 1048576).toFixed(1)} MB). Keep it under 5 MB.` };
  return { url: att.url, type, name: String(att.filename || "image").slice(0, 80) };
}

/** Bytes to base64, in chunks so big pictures don't overflow. */
export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Download the picture and turn it into a data URL ("data:image/png;base64,..."). */
export async function imageDataUrl(image, { timeoutMs = 10000 } = {}) {
  const res = await fetch(image.url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Discord gave ${res.status} for the picture`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("picture too big");
  return `data:${image.type};base64,${toBase64(bytes)}`;
}

/** Your message plus the picture, in the shape vision models read. */
export function withImage(text, dataUrl) {
  return [
    { type: "text", text: text || "(Your master sent you this picture without saying anything.)" },
    { type: "image_url", image_url: { url: dataUrl } },
  ];
}

/**
 * A short plain description of the picture, saved in her chat history so she still "remembers" it
 * in later chats (those go to gpt-oss, which can't see). Returns null if it fails.
 */
export async function describeImage(env, dataUrl) {
  for (const model of visionModels(env)) {
    try {
      const { output } = await runModel(env, model, {
        messages: [{ role: "user", content: withImage(
          "Describe this picture in 1 or 2 plain sentences: what is in it, the style (photo, drawing, screenshot), main colors, and any text in it. Facts only, no opinions.",
          dataUrl) }],
        max_tokens: 120, temperature: 0.2, timeoutMs: 15000,
      });
      const text = typeof output === "string" ? output.replace(/\s+/g, " ").trim() : "";
      if (text) return text.slice(0, 400);
    } catch (e) {
      console.log(`describe image with ${model} failed:`, e.message);
    }
  }
  return null;
}
