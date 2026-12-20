/**
 * The installed app never scrolls the page itself (html and body are fixed, panes scroll
 * inside). On iOS the keyboard, a focus zoom or a pinch can still pan the visual viewport,
 * and with nothing to scroll back the header or the tab bar is left off screen. This puts
 * the page back at the origin once the keyboard closes or a zoom ends.
 */
export function installMobileViewport(
  win: Window = window,
  doc: Document = document,
): () => void {
  const reset = () => {
    const vv = win.visualViewport;
    if (vv && vv.scale > 1.01) return; // the user is still zoomed in, leave it
    if (win.scrollX !== 0 || win.scrollY !== 0) win.scrollTo(0, 0);
  };
  const onFocusOut = () => setTimeout(reset, 100);

  doc.addEventListener('focusout', onFocusOut);
  win.visualViewport?.addEventListener('resize', reset);
  return () => {
    doc.removeEventListener('focusout', onFocusOut);
    win.visualViewport?.removeEventListener('resize', reset);
  };
}
