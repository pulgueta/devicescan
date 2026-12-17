import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { closeFilterPreview, jpegDataUri, renderFilterPreview } from "@/composition-root";

import type { PageShadow } from "../application/filter-page";
import { previewQueue } from "../application/filter-panel";
import type { FilterSettings } from "../application/filter-panel";
import type { FilterPreview, PdfFilterPanel } from "../application/filter-preview";

type Picture = { uri: string; autoChoice: string | undefined; ms: number };
export type Panel = PdfFilterPanel | { settings: FilterSettings; picture: Picture | null };
type Session = {
  handle: FilterPreview;
  settings: FilterSettings;
  applying: boolean;
  request: (settings: FilterSettings) => void;
  close: () => Promise<void>;
};

async function removeBase(handle: FilterPreview) {
  try {
    await closeFilterPreview(handle);
  } catch (error) {
    if (__DEV__) console.warn(`CLOSE_FILTER_PREVIEW failed: ${String(error)}`);
  }
}

export function useFilterPreview(
  openPreview: (documentId: string, pageId: string) => Promise<FilterPreview | PdfFilterPanel>,
  applyFilter: (
    documentId: string,
    filter: FilterSettings["filter"],
    intensity: number,
    shadow: PageShadow,
  ) => Promise<void>,
  clearFailure: () => void,
  previewFailed: () => void,
) {
  const navigation = useNavigation();
  const [panel, setPanel] = useState<Panel | null>(null);
  const session = useRef<Session | null>(null);
  const generation = useRef(0);
  const closing = useRef<Promise<void> | undefined>(undefined);

  const close = useCallback(() => {
    generation.current += 1;
    setPanel(null);
    if (!session.current) return;
    closing.current = session.current.close();
    session.current = null;
    clearFailure();
  }, [clearFailure]);

  useFocusEffect(useCallback(() => close, [close]));
  const cancel = () => {
    if (!session.current?.applying) close();
  };

  const open = useCallback(
    async (documentId: string, pageId: string) => {
      if (!navigation.isFocused()) return;
      const id = generation.current;
      await closing.current;
      if (id !== generation.current) return;
      const handle = await openPreview(documentId, pageId);
      if ("message" in handle) {
        if (id === generation.current) setPanel(handle);
        return;
      }
      // The screen can lose focus before the base is ready.
      if (id !== generation.current) {
        await removeBase(handle);
        return;
      }

      const settings = {
        filter: handle.filter,
        intensity: handle.filterIntensity,
        removeShadows: handle.removeShadows,
      };
      const queue = previewQueue(
        (value) => renderFilterPreview(handle, value.filter, value.intensity, value.removeShadows),
        ({ bytes, autoChoice, ms }) => {
          const picture = {
            uri: jpegDataUri(bytes),
            autoChoice: session.current?.settings.filter === "auto" ? autoChoice : undefined,
            ms,
          };
          setPanel((current) => (current?.settings ? { ...current, picture } : current));
        },
        () => {
          if (!session.current?.applying) previewFailed();
        },
      );
      // Apply and a loss of focus can close the same preview.
      let cleanup: Promise<void> | undefined;
      const finish = async () => {
        await queue.close();
        await removeBase(handle);
      };
      session.current = {
        handle,
        settings,
        applying: false,
        request: (value) => void queue.request(value),
        close: () => (cleanup ??= finish()),
      };
      setPanel({ settings, picture: null });
      void queue.request(settings);
    },
    [navigation, openPreview, previewFailed],
  );

  const change = (settings: FilterSettings) => {
    const current = session.current;
    if (!current || current.applying) return;
    current.settings = settings;
    clearFailure();
    setPanel((before) => (before?.settings ? { ...before, settings } : before));
    current.request(settings);
  };

  const apply = async (reload?: () => Promise<unknown>) => {
    const current = session.current;
    if (!current || current.applying) return false;
    current.applying = true;
    try {
      const { filter, intensity, removeShadows } = current.settings;
      const { documentId, pageId } = current.handle;
      await applyFilter(documentId, filter, intensity, { pageId, removeShadows });
      await current.close();
      await reload?.();
      if (session.current !== current) return false;
      close();
      return true;
    } finally {
      current.applying = false;
    }
  };

  return { panel, open, change, cancel, apply };
}
