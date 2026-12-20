import { installMobileViewport } from './mobile-viewport';

function fakeWindow(scrollY: number, scale = 1) {
  const listeners: Record<string, () => void> = {};
  const win = {
    scrollX: 0,
    scrollY,
    scrollTo: jest.fn(),
    visualViewport: {
      scale,
      addEventListener: (n: string, f: () => void) => (listeners[n] = f),
      removeEventListener: jest.fn(),
    },
  } as unknown as Window;
  return { win, listeners };
}

describe('installMobileViewport', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('puts the page back at the top when the keyboard closes', () => {
    const { win } = fakeWindow(120);
    const stop = installMobileViewport(win, document);
    document.dispatchEvent(new Event('focusout'));
    jest.advanceTimersByTime(150);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    stop();
  });

  it('resets when the visual viewport resizes', () => {
    const { win, listeners } = fakeWindow(80);
    installMobileViewport(win, document);
    listeners['resize']();
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('leaves a deliberate zoom alone and does nothing when already at the top', () => {
    const zoomed = fakeWindow(80, 2);
    installMobileViewport(zoomed.win, document);
    zoomed.listeners['resize']();
    expect(zoomed.win.scrollTo).not.toHaveBeenCalled();

    const top = fakeWindow(0);
    installMobileViewport(top.win, document);
    top.listeners['resize']();
    expect(top.win.scrollTo).not.toHaveBeenCalled();
  });
});
