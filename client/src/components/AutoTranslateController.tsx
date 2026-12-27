import { useEffect } from "react";
import { useI18n, translatePhrase } from "@/lib/i18n";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "SVG", "TEXTAREA", "INPUT", "SELECT", "OPTION"]);

const originalTextMap = new WeakMap<Text, string>();
const originalPlaceholderMap = new WeakMap<HTMLElement, string>();

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest("[data-no-translate='true'], .leaflet-container, code, pre")) return true;
  return false;
}

function applyTranslationToSubtree(root: Node, locale: string) {
  if (typeof document === "undefined") return;

  // 1. Translate safe text nodes
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const parent = node.parentElement;
    if (!shouldSkipElement(parent)) {
      const current = node.nodeValue ?? "";
      if (current.trim().length > 0) {
        if (!originalTextMap.has(node)) {
          originalTextMap.set(node, current);
        }
        const source = originalTextMap.get(node) ?? current;
        const next = locale === "en" ? source : translatePhrase(source, locale as any);
        if (next !== current) {
          node.nodeValue = next;
        }
      }
    }
    node = walker.nextNode() as Text | null;
  }

  // 2. Translate input/textarea placeholders
  if (root instanceof Element || root === document.body) {
    const container = root as Element;
    const inputs = container.querySelectorAll<HTMLElement>("input[placeholder], textarea[placeholder]");
    inputs.forEach((el) => {
      if (el.closest("[data-no-translate='true'], .leaflet-container")) return;
      const currentPh = el.getAttribute("placeholder") ?? "";
      if (!currentPh) return;
      if (!originalPlaceholderMap.has(el)) {
        originalPlaceholderMap.set(el, currentPh);
      }
      const sourcePh = originalPlaceholderMap.get(el) ?? currentPh;
      const nextPh = locale === "en" ? sourcePh : translatePhrase(sourcePh, locale as any);
      if (nextPh !== currentPh) {
        el.setAttribute("placeholder", nextPh);
      }
    });
  }
}

/**
 * Lossless full-app translation controller mounted inside `I18nProvider`.
 * Translates UI headings, sidebar items, buttons, badges, and placeholders
 * across all pages offline using the curated WHO EPI dictionary while
 * preserving proper nouns, vaccine codes, maps, and user-entered values.
 */
export function AutoTranslateController() {
  const { locale } = useI18n();

  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return;

    let rafId: number | null = null;
    const runSweep = () => {
      rafId = null;
      applyTranslationToSubtree(document.body, locale);
    };

    runSweep();

    if (locale === "en") return;

    const observer = new MutationObserver(() => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(runSweep);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [locale]);

  return null;
}
