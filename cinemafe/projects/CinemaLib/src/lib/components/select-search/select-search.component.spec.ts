import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatSelectModule } from '@angular/material/select';
import { provideTranslateService } from '@ngx-translate/core';
import { SelectSearchComponent } from './select-search.component';

const CITIES = ['Hà Nội', 'Đà Nẵng', 'Huế', 'Hải Phòng', 'Cần Thơ', 'Đà Lạt', 'Vinh', 'Nha Trang', 'Quy Nhơn'];

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, MatSelectModule, SelectSearchComponent],
  template: `
    <mat-select id="one" [formControl]="one">
      <cl-select-search />
      @for (c of cities(); track c) { <mat-option [value]="c">{{ c }}</mat-option> }
    </mat-select>
    <mat-select id="many" multiple [formControl]="many">
      <cl-select-search />
      @for (c of cities(); track c) { <mat-option [value]="c">{{ c }}</mat-option> }
    </mat-select>`,
})
class HostComponent {
  cities = signal(CITIES);
  one = new FormControl('Vinh');
  many = new FormControl<string[]>(['Vinh']);
}

describe('SelectSearchComponent', () => {
  let fixture: ComponentFixture<HostComponent>;

  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();
    fixture.detectChanges();
  };
  const open = async (id: string) => {
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`#${id} .mat-mdc-select-trigger`)!.click();
    await settle();
  };
  const box = () => document.querySelector<HTMLInputElement>('.cl-select-search-input');
  const type = async (text: string) => {
    box()!.value = text;
    box()!.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('.mat-mdc-select-panel mat-option'));
  const shown = () => options().filter(o => o.style.display !== 'none').map(o => o.textContent!.trim());
  const press = async (key: string, keyCode: number) => {
    box()!.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    await settle();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideTranslateService({ fallbackLang: 'vi' })] });
    fixture = TestBed.createComponent(HostComponent);
    await settle();
  });

  it('narrows the options while typing, ignoring case and accents, and focuses the box on open', async () => {
    await open('one');
    expect(document.activeElement).toBe(box());
    expect(shown()).toEqual(CITIES);
    await type('da');
    expect(shown()).toEqual(['Đà Nẵng', 'Đà Lạt']);
    await type('');
    expect(shown()).toEqual(CITIES);
  });

  it('keeps the current value when it is filtered out, and Enter picks the first match', async () => {
    await open('one');
    await type('da');
    expect(fixture.componentInstance.one.value).toBe('Vinh');
    await press('Enter', 13);
    expect(fixture.componentInstance.one.value).toBe('Đà Nẵng');
  });

  it('arrow keys skip the options that do not match', async () => {
    await open('one');
    await type('da');
    await press('ArrowDown', 40);
    await press('Enter', 13);
    expect(fixture.componentInstance.one.value).toBe('Đà Lạt');
  });

  it('a space or a letter edits the text instead of picking an option', async () => {
    await open('one');
    await type('da');
    await press(' ', 32);
    await press('h', 72);
    expect(fixture.componentInstance.one.value).toBe('Vinh');
  });

  it('says so when nothing matches, and Enter then picks nothing', async () => {
    await open('one');
    await type('zzz');
    expect(shown()).toEqual([]);
    expect(document.querySelector('.cl-select-search-none')!.textContent).toContain('selectSearch.noMatch');
    await press('Enter', 13);
    expect(fixture.componentInstance.one.value).toBe('Vinh');
  });

  it('a multiple select keeps the ticked options that the search hides', async () => {
    await open('many');
    await type('hue');
    options().find(o => o.textContent!.trim() === 'Huế')!.click();
    await settle();
    expect(fixture.componentInstance.many.value).toEqual(['Huế', 'Vinh']);
    expect(document.activeElement).toBe(box());
  });

  it('shows no box for a short list, and adds it when a longer list arrives while open', async () => {
    fixture.componentInstance.cities.set(CITIES.slice(0, 7));
    await settle();
    await open('one');
    expect(box()).toBeNull();
    fixture.componentInstance.cities.set(CITIES);
    await settle();
    await settle();
    expect(box()).not.toBeNull();
  });
});
