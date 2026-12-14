import {
  type Document,
  DOMParser,
  type Element,
  XMLSerializer,
} from "@xmldom/xmldom";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const REMOVED_ELEMENTS = new Set([
  "animate",
  "animatemotion",
  "animatetransform",
  "audio",
  "discard",
  "embed",
  "foreignobject",
  "handler",
  "iframe",
  "object",
  "script",
  "set",
  "video",
]);
const URI_ATTRIBUTES = new Set([
  "action",
  "background",
  "cite",
  "classid",
  "codebase",
  "data",
  "formaction",
  "href",
  "longdesc",
  "manifest",
  "poster",
  "src",
]);
const RASTER_DATA_IMAGE =
  /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+=*$/i;
const ICC_PROFILE_DATA =
  /^data:application\/vnd\.iccprofile;base64,[a-z0-9+/]+=*$/i;

function decodeCssEscapes(value: string): string {
  return value.replace(
    /\\([0-9a-f]{1,6})(?:\r\n|[\t\n\f\r ])?|\\([^\r\n\f])/gi,
    (_match, hex: string | undefined, escaped: string | undefined) => {
      if (!hex) return escaped ?? "";
      const codePoint = Number.parseInt(hex, 16);
      return codePoint === 0 || codePoint > 0x10ffff
        ? "\uFFFD"
        : String.fromCodePoint(codePoint);
    },
  );
}

function removeUriControlCharacters(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0);
      return (
        codePoint !== undefined &&
        codePoint > 0x20 &&
        (codePoint < 0x7f || codePoint > 0x9f)
      );
    })
    .join("");
}

function hasUnsafeCssResource(value: string): boolean {
  const css = decodeCssEscapes(value).replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@import\b|expression\s*\(/i.test(css)) return true;
  if (!/\burl\s*\(/i.test(css)) return false;

  let foundUrl = false;
  for (const match of css.matchAll(/url\s*\(\s*(?:(["'])(.*?)\1|([^)]*))\s*\)/gi)) {
    foundUrl = true;
    const target = (match[2] ?? match[3] ?? "").trim();
    if (!target.startsWith("#") || target.length < 2) return true;
  }

  // Invalid or unusually escaped CSS must not pass through as an unexamined URL.
  return !foundUrl;
}

function isSafeUriAttribute(element: Element, attributeName: string, value: string): boolean {
  const normalizedName = attributeName.toLowerCase();
  const elementName = element.localName!.toLowerCase();
  // Control characters are stripped on purpose so they cannot split a scheme.
  const compactValue = removeUriControlCharacters(value.trim()).toLowerCase();

  // Links are not needed by the warehouse map and can trigger same-document or
  // external navigation even when their target is otherwise a safe fragment.
  if (elementName === "a") return false;

  if (normalizedName === "href" && compactValue.startsWith("#")) return true;

  if (
    elementName === "image" &&
    normalizedName === "href" &&
    RASTER_DATA_IMAGE.test(compactValue)
  ) {
    return true;
  }

  // The bundled floor plan embeds its print color profile as inert ICC data.
  if (
    elementName === "color-profile" &&
    normalizedName === "href" &&
    ICC_PROFILE_DATA.test(compactValue)
  ) {
    return true;
  }

  return false;
}

function removeElement(element: Element): boolean {
  const parent = element.parentNode;
  if (!parent) return false;
  parent.removeChild(element);
  return true;
}

function sanitizeElement(element: Element): boolean {
  let changed = false;
  // xmldom assigns localName when parsing elements and attributes, although
  // its shared Node declaration permits null for other node kinds.
  const elementName = element.localName!.toLowerCase();

  if (REMOVED_ELEMENTS.has(elementName)) return removeElement(element);
  if (elementName === "style" && hasUnsafeCssResource(element.textContent ?? "")) {
    return removeElement(element);
  }

  for (const attribute of Array.from(element.attributes)) {
    const attributeName = attribute.name.toLowerCase();
    const localName = attribute.localName!.toLowerCase();

    if (
      /^on[a-z]/i.test(attributeName) ||
      attributeName === "xml:base" ||
      (URI_ATTRIBUTES.has(localName) &&
        !isSafeUriAttribute(element, localName, attribute.value)) ||
      hasUnsafeCssResource(attribute.value)
    ) {
      element.removeAttributeNode(attribute);
      changed = true;
    }
  }

  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1) {
      changed = sanitizeElement(child as Element) || changed;
    } else if (child.nodeType === 7) {
      element.removeChild(child);
      changed = true;
    }
  }
  return changed;
}

/**
 * Parse and neutralize active SVG content for both upload and inline rendering.
 * Safe input is returned byte-for-byte unchanged so ordinary floor-plan artwork
 * and its content hash remain stable.
 */
export function sanitizeFloorPlanSvg(svg: string): string {
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(svg)) {
    throw new Error("SVG document types and custom entities are not allowed");
  }

  let document: Document;
  try {
    document = new DOMParser({
      onError: () => {
        throw new Error("SVG must be well-formed XML");
      },
    }).parseFromString(svg, "image/svg+xml");
  } catch {
    throw new Error("SVG must be well-formed XML");
  }

  const root = document.documentElement;
  if (
    !root ||
    root.localName !== "svg" ||
    (root.namespaceURI && root.namespaceURI !== SVG_NAMESPACE)
  ) {
    throw new Error("SVG document must have an SVG root element");
  }

  let changed = false;
  for (const child of Array.from(document.childNodes)) {
    if (child.nodeType === 7) {
      document.removeChild(child);
      changed = true;
    } else if (child.nodeType === 1) {
      changed = sanitizeElement(child as Element) || changed;
    }
  }

  if (!changed) return svg;

  try {
    return new XMLSerializer().serializeToString(root, { requireWellFormed: true });
  } catch {
    throw new Error("SVG could not be safely serialized");
  }
}
