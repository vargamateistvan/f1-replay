import { useEffect, type DependencyList, type RefObject } from "react";

const MOBILE_QUERY = "(max-width: 767px)";

/**
 * Keeps a table header below a sticky page element while the phone page scrolls.
 * Overflow containers stop CSS sticky from following the document, so the
 * header is translated instead, stopping at the end of its container.
 */
export function usePinnedMobileHeader(
  containerRef: RefObject<HTMLElement>,
  headerRef: RefObject<HTMLElement>,
  stickyTopRef: RefObject<HTMLElement> | undefined,
  deps: DependencyList,
) {
  useEffect(() => {
    const container = containerRef.current;
    const header = headerRef.current;
    if (!container || !header) return;

    const update = () => {
      if (!window.matchMedia(MOBILE_QUERY).matches) {
        header.style.transform = "";
        return;
      }
      const bounds = container.getBoundingClientRect();
      const top = Math.max(0, stickyTopRef?.current?.getBoundingClientRect().bottom ?? 0);
      const offset = Math.max(0, Math.min(top - bounds.top, bounds.height - header.offsetHeight));
      header.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
    };
    const observer = new ResizeObserver(update);
    observer.observe(container);
    if (stickyTopRef?.current) observer.observe(stickyTopRef.current);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      header.style.transform = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, headerRef, stickyTopRef, ...deps]);
}
