import { App, TFile } from "obsidian";
import { ASSET_ID, Item, validItems } from "./model";

export const SIDECAR = ".annotator.json";
// The editable source of a pasted picture that was itself annotated: its asset holds the flattened result.
export interface Layer { baseImage: string; items: Item[] }
// A pasted picture after annotating it; assets and layers hold the pictures pasted inside it, at any depth.
export interface PictureEdit { id: string; data: string; baseImage: string; items: Item[]; assets: Record<string, string>; layers: Record<string, Layer> }

// The pictures the items refer to, including those pasted inside annotated pictures.
export function pictureIds(items: Item[], layerOf: (id: string) => Layer | undefined): Set<string> {
  const found = new Set<string>(), visit = (list: Item[]): void => {
    for (const item of list) if (item.type === "image" && item.image && !found.has(item.image)) { found.add(item.image); visit(layerOf(item.image)?.items ?? []); }
  };
  visit(items);
  return found;
}
// A badge: the item at index on the image itself (parent null) or inside the annotated picture with the id parent.
export interface Place { parent: string | null; index: number }
export interface AnnotationDocument {
  version: 1;
  sourcePath: string;
  baseImage: string;
  outputHash: string;
  items: Item[];
  // Pasted pictures as PNG data URLs, keyed by the hash that image items refer to.
  assets?: Record<string, string>;
  layers?: Record<string, Layer>;
}

export async function hash(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
}

export function imageData(bytes: ArrayBuffer, extension: string): string {
  const mime = ({ jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" } as Record<string, string>)[extension.toLowerCase()] ?? "image/png";
  const array = new Uint8Array(bytes);
  let raw = "";
  for (let i = 0; i < array.length; i += 8192) raw += String.fromCharCode(...array.subarray(i, i + 8192));
  return `data:${mime};base64,${btoa(raw)}`;
}

export function parseDocument(text: string): AnnotationDocument {
  const data: unknown = JSON.parse(text);
  const d = data as Partial<AnnotationDocument> | null;
  if (!d || d.version !== 1 || typeof d.sourcePath !== "string" || typeof d.baseImage !== "string" ||
    !/^data:image\/(png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/]+=*$/.test(d.baseImage) ||
    typeof d.outputHash !== "string" || !/^[a-f0-9]{64}$/.test(d.outputHash) || !validItems(d.items)) throw new Error("Invalid annotation document");
  const assets: unknown = d.assets ?? {};
  if (typeof assets !== "object" || Array.isArray(assets)) throw new Error("Invalid annotation document");
  const entries = new Map<string, unknown>(Object.entries(assets as object));
  if (![...entries].every(([id, value]) => ASSET_ID.test(id) && typeof value === "string" && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value)) ||
    d.items.some(item => item.type === "image" && !entries.has(item.image!))) throw new Error("Invalid annotation document");
  const layers: unknown = d.layers ?? {};
  if (typeof layers !== "object" || Array.isArray(layers) || !Object.entries(layers as object).every(([id, value]: [string, unknown]) => {
    const layer = value as Partial<Layer> | null;
    return entries.has(id) && !!layer && typeof layer.baseImage === "string" && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(layer.baseImage) &&
      validItems(layer.items) && layer.items.every(item => item.type !== "image" || entries.has(item.image!));
  })) throw new Error("Invalid annotation document");
  return d as AnnotationDocument;
}

// Points one badge at an annotated version of its picture and drops pictures nothing refers to any more. The badge
// is on the image itself (parent null) or inside the annotated picture with the id given as parent.
export function replacePicture(document: AnnotationDocument, parent: string | null, index: number, expected: string, picture: PictureEdit): AnnotationDocument {
  const list = parent === null ? document.items : document.layers?.[parent]?.items, badge = list?.[index];
  if (!list || badge?.type !== "image" || badge.image !== expected) throw new Error("Annotation document changed");
  const changed = list.map((item, i) => i === index ? { ...item, image: picture.id } : item), items = parent === null ? changed : document.items;
  const everyLayer = new Map(Object.entries({ ...document.layers, ...picture.layers, ...(picture.items.length ? { [picture.id]: { baseImage: picture.baseImage, items: picture.items } } : {}) }));
  // A picture looks the same whatever its badges hold, so the one the badge is in keeps its id.
  if (parent !== null) everyLayer.set(parent, { baseImage: document.layers![parent].baseImage, items: changed });
  const used = pictureIds(items, id => everyLayer.get(id));
  const keep = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([id]) => used.has(id)));
  const assets = keep({ ...document.assets, ...picture.assets, [picture.id]: picture.data });
  const layers = keep(Object.fromEntries(everyLayer));
  return { ...document, items, assets, layers: Object.keys(layers).length ? layers : undefined };
}

// Where the badge with a wanted title is: on the image itself if one is there, otherwise inside the pictures behind
// its badges, the outermost first.
export function findBadge(document: AnnotationDocument, wanted: (title: string) => boolean): Place | null {
  const seen = new Set<string>(), queue: Array<{ parent: string | null; items: Item[] }> = [{ parent: null, items: document.items }];
  for (let i = 0; i < queue.length; i++) {
    const { parent, items } = queue[i], index = items.findIndex(item => item.type === "image" && wanted(item.text ?? ""));
    if (index >= 0) return { parent, index };
    for (const item of items) {
      const id = item.type === "image" ? item.image ?? "" : "", layer = document.layers?.[id];
      if (layer && !seen.has(id)) { seen.add(id); queue.push({ parent: id, items: layer.items }); }
    }
  }
  return null;
}

export async function readDocument(app: App, file: TFile, bytes: ArrayBuffer): Promise<AnnotationDocument | null> {
  const sidecar = app.vault.getAbstractFileByPath(file.path + SIDECAR);
  if (!sidecar) return null;
  if (!(sidecar instanceof TFile)) throw new Error("Annotation path is a folder");
  const document = parseDocument(await app.vault.read(sidecar));
  if (document.outputHash !== await hash(bytes)) throw new Error("Image changed outside Image Annotator");
  return document;
}

// Keep the PNG and its editable document consistent, including failed writes.
export async function writeDocument(app: App, path: string, bytes: ArrayBuffer, document: AnnotationDocument, expectedHash: string | null): Promise<TFile> {
  const existing = app.vault.getAbstractFileByPath(path);
  const sidecar = app.vault.getAbstractFileByPath(path + SIDECAR);
  if (existing && !(existing instanceof TFile) || sidecar && !(sidecar instanceof TFile)) throw new Error("Output path is a folder");
  const previousImage = existing instanceof TFile ? await app.vault.readBinary(existing) : null;
  if (expectedHash === null ? existing || sidecar : !previousImage || await hash(previousImage) !== expectedHash) throw new Error("Output changed; reopen the image before saving");
  const previousDocument = sidecar instanceof TFile ? await app.vault.read(sidecar) : null;
  let result: TFile | null = null;
  try {
    if (sidecar instanceof TFile) await app.vault.modify(sidecar, JSON.stringify(document));
    else await app.vault.create(path + SIDECAR, JSON.stringify(document));
    result = existing instanceof TFile ? existing : await app.vault.createBinary(path, bytes);
    if (existing instanceof TFile) await app.vault.modifyBinary(existing, bytes);
    return result;
  } catch (error) {
    if (existing instanceof TFile && previousImage) await app.vault.modifyBinary(existing, previousImage);
    else {
      const created = app.vault.getAbstractFileByPath(path);
      if (created instanceof TFile && result === created) await app.fileManager.trashFile(created);
    }
    const currentSidecar = app.vault.getAbstractFileByPath(path + SIDECAR);
    if (currentSidecar instanceof TFile) {
      if (previousDocument !== null) await app.vault.modify(currentSidecar, previousDocument);
      else await app.fileManager.trashFile(currentSidecar);
    }
    throw error;
  }
}
