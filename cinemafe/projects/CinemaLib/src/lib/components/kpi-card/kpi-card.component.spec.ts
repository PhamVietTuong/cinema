import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { KpiCardComponent, KpiCardVariant } from './kpi-card.component';

@Component({
  standalone: true,
  imports: [KpiCardComponent],
  template: `<cl-kpi-card label="Revenue today" [value]="value" [icon]="icon" [variant]="variant" [delta]="delta" deltaLabel="vs yesterday" />`,
})
class HostComponent {
  value: string | number | null = 1200;
  icon: string | null = null;
  variant: KpiCardVariant = 'default';
  delta: number | null = null;
}

describe('KpiCardComponent', () => {
  const setup = (configure: (host: HostComponent) => void = () => {}) => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    const fixture = TestBed.createComponent(HostComponent);
    configure(fixture.componentInstance);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the label and the figure', () => {
    const el = setup();
    expect(el.querySelector('.kpi-label')?.textContent).toContain('Revenue today');
    expect(el.querySelector('.kpi-value')?.textContent).toContain('1200');
    expect(el.querySelector('.ad-card')).not.toBeNull();
  });

  it('puts the icon beside the label in the stub variant', () => {
    const el = setup(h => { h.variant = 'stub'; h.icon = 'movie'; });
    expect(el.querySelector('.kpi--stub')).not.toBeNull();
    expect(el.querySelector('.kpi-head .kpi-icon mat-icon')?.textContent).toContain('movie');
  });

  it('omits the icon chip when no icon is given', () => {
    const el = setup(h => { h.variant = 'stub'; });
    expect(el.querySelector('.kpi-icon')).toBeNull();
  });

  it('marks the compact variant', () => {
    const el = setup(h => { h.variant = 'compact'; });
    expect(el.querySelector('.kpi--compact')).not.toBeNull();
    expect(el.querySelector('.kpi-head')).toBeNull();
  });

  it('renders nothing for a missing value instead of "null"', () => {
    const el = setup(h => { h.value = null; });
    expect(el.querySelector('.kpi-value')?.textContent?.trim()).toBe('');
  });

  it('hides the delta line when there is no baseline', () => {
    const el = setup();
    expect(el.querySelector('.kpi-delta')).toBeNull();
  });

  it('shows an up delta with a comma decimal and the caption', () => {
    const el = setup(h => { h.delta = 12.44; });
    const fig = el.querySelector('.kpi-delta-figure');
    expect(fig?.textContent).toContain('▲ 12,4%');
    expect(fig?.classList).toContain('kpi-delta--up');
    expect(el.querySelector('.kpi-delta-label')?.textContent).toContain('vs yesterday');
  });

  it('shows a down delta without a minus sign, and a flat delta as neutral', () => {
    const down = setup(h => { h.delta = -3.26; });
    expect(down.querySelector('.kpi-delta-figure')?.textContent).toContain('▼ 3,3%');
    expect(down.querySelector('.kpi-delta--down')).not.toBeNull();
    TestBed.resetTestingModule();
    const flat = setup(h => { h.delta = 0; });
    expect(flat.querySelector('.kpi-delta--up, .kpi-delta--down')).toBeNull();
  });
});
