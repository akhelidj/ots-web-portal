import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReportStatistic } from '@portal/core/offline/models/types';
import { ReportStatisticsComponent } from './report-statistics.component';

const STATS: ReportStatistic[] = [
  { id: 's1', label: 'Pin need repair', value: '0', serials: [] },
  { id: 's2', label: 'Box need repair', value: '2', serials: ['A1', 'A2'] },
];

describe('ReportStatisticsComponent (read-only cards)', () => {
  let f: ComponentFixture<ReportStatisticsComponent>;
  let c: ReportStatisticsComponent;

  const el = () => f.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ReportStatisticsComponent] });
    f = TestBed.createComponent(ReportStatisticsComponent);
    c = f.componentInstance;
  });

  it('shows each label and value, a zero included', () => {
    c.statistics = STATS;
    f.detectChanges();
    const text = el().textContent ?? '';
    expect(text).toContain('Pin need repair');
    expect(text).toContain('Box need repair');
    expect(text).toContain('0');
    expect(text).toContain('2');
  });

  it('renders nothing when there are no statistics', () => {
    f.detectChanges();
    expect(el().querySelector('[data-testid="statistics-grid"]')).toBeNull();
  });

  it.each(['ops', 'customer'] as const)(
    'offers no editor (%s variant)',
    (variant) => {
      c.statistics = STATS;
      c.variant = variant;
      f.detectChanges();
      expect(el().querySelector('[data-testid="statistics-edit"]')).toBeNull();
      expect(
        el().querySelector('[data-testid="statistics-editor"]'),
      ).toBeNull();
    },
  );

  describe('a manual statistic', () => {
    const MANUAL: ReportStatistic = {
      id: 'stat:visual',
      label: 'Visual rejects',
      value: '—',
      serials: [],
      manualField: 'visual',
    };
    const input = () =>
      el().querySelector<HTMLInputElement>(
        '[data-testid="manual-stat-visual"]',
      );

    it('is typed into the card by someone who may edit, and saved on change', () => {
      c.statistics = [MANUAL];
      c.canEditManual = true;
      const saved: { field: string; value: string }[] = [];
      c.manualSave.subscribe((e) => saved.push(e));
      f.detectChanges();
      const box = input();
      expect(box).not.toBeNull();
      expect(box?.value).toBe('');
      box!.value = ' 7 ';
      box!.dispatchEvent(new Event('change'));
      expect(saved).toEqual([{ field: 'visual', value: '7' }]);
    });

    it('is read-only for everyone else', () => {
      c.statistics = [MANUAL];
      c.canEditManual = false;
      f.detectChanges();
      expect(input()).toBeNull();
      expect(el().textContent).toContain('Visual rejects');
    });
  });

  it('only a card with serials is clickable, and it emits the statistic', () => {
    c.statistics = STATS;
    const opened: ReportStatistic[] = [];
    c.statisticOpen.subscribe((s) => opened.push(s));
    f.detectChanges();
    const clickable = el().querySelectorAll('[role="button"]');
    expect(clickable).toHaveLength(1);
    (clickable[0] as HTMLElement).click();
    expect(opened).toEqual([STATS[1]]);
  });

  it('customer variant: a card with serials is a button, one without is not', () => {
    c.statistics = STATS;
    c.variant = 'customer';
    f.detectChanges();
    expect(el().querySelectorAll('button')).toHaveLength(1);
    expect(el().textContent).toContain('Pin need repair');
  });
});
