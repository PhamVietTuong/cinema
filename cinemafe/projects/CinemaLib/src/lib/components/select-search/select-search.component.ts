import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, OnInit, ViewEncapsulation, afterNextRender, inject, input,
  signal, viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatOption } from '@angular/material/core';
import { MatSelect } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { SEARCHABLE_FROM, matchesSearch } from '../../utils/search-text';

/** Keys the select itself handles while the search box has focus; every other key only edits the text. */
const SELECT_KEYS = ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'];
/** Longer than the panel's closing animation, so the full list does not flash back while it fades out. */
const RESTORE_DELAY_MS = 200;

/**
 * Search box for a long `mat-select`: put it first inside the select and the options narrow down while the
 * user types (case- and accent-insensitive, by the visible option text). It works with any select, single or
 * `multiple`, reactive form or `ngModel`, because the options are only hidden: the value and the selected
 * options are never touched. Lists shorter than `minOptions` show no box.
 *
 * Usage:
 * `<mat-select formControlName="theaterId"><cl-select-search /> ...options... </mat-select>`
 */
@Component({
  selector: 'cl-select-search',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './select-search.component.html',
  styleUrl: './select-search.component.scss',
  host: {
    class: 'cl-select-search',
    '[class.cl-select-search--on]': 'enabled()',
    '[class.cl-select-search--none]': 'noMatch()',
  },
})
export class SelectSearchComponent implements OnInit {
  private readonly _select = inject(MatSelect);
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _cdr = inject(ChangeDetectorRef);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _injector = inject(Injector);

  /** Number of options from which the box is shown. */
  readonly minOptions = input<number>(SEARCHABLE_FROM);

  readonly enabled = signal(false);
  readonly query = signal('');
  readonly noMatch = signal(false);
  readonly activeId = signal<string | null>(null);

  private readonly _box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly _hidden = new Set<MatOption>();
  private _openSubs: Subscription | null = null;
  private _restoreTimer: ReturnType<typeof setTimeout> | undefined;

  get panelId(): string {
    return `${this._select.id}-panel`;
  }

  ngOnInit(): void {
    this._select.openedChange.pipe(takeUntilDestroyed(this._destroyRef)).subscribe(open => {
      if (open) {
        this._onOpen();
      } else {
        this._onClose();
      }
    });
    this._destroyRef.onDestroy(() => {
      this._openSubs?.unsubscribe();
      clearTimeout(this._restoreTimer);
    });
  }

  onInput(event: Event): void {
    event.stopPropagation();
    this.query.set((event.target as HTMLInputElement).value);
    this._filter();
    this._highlightFirst();
  }

  onKeydown(event: KeyboardEvent): void {
    // Escape has to reach the document, where the overlay closes the panel.
    if (event.key === 'Escape') {
      return;
    }
    // The panel is a DOM child of the select and both listen for keys, so a bubbling key would be handled twice
    // (Enter: pick and close, then open again). Hand it over exactly once instead.
    event.stopPropagation();
    // While an IME (Vietnamese Telex included) composes a word, Enter and the arrows belong to it.
    if (event.isComposing || !SELECT_KEYS.includes(event.key)) {
      return;
    }
    // For the same reason a form around the select would be submitted by Enter.
    if (event.key === 'Enter') {
      event.preventDefault();
    }
    this._select._handleKeydown(event);
  }

  private _onOpen(): void {
    clearTimeout(this._restoreTimer);
    this._reset();

    const keys = this._select._keyManager;
    // The select's own rule (disabled options are skipped only while it is closed) plus the filtered-out ones.
    keys.skipPredicate(option => this._hidden.has(option) || (!this._select.panelOpen && option.disabled));

    this._openSubs?.unsubscribe();
    this._openSubs = new Subscription();
    this._openSubs.add(keys.change.subscribe(() => this._onActiveChange()));
    // Options can arrive while the panel is open (lists loaded on first open). Wait until their text is rendered.
    this._openSubs.add(this._select.options.changes.subscribe(() => queueMicrotask(() => this._onOptionsChanged())));
    // Ticking an option of a multiple select moves focus to the select; give it back to someone who is searching.
    this._openSubs.add(this._select.optionSelectionChanges.subscribe(change => {
      if (change.isUserInput && this._select.multiple && this.query()) {
        this._focusBox();
      }
    }));
    this._enable();
  }

  private _onClose(): void {
    this._openSubs?.unsubscribe();
    this._openSubs = null;
    this._hidden.clear();
    this._restoreTimer = setTimeout(() => this._reset(), RESTORE_DELAY_MS);
  }

  private _onOptionsChanged(): void {
    if (!this._select.panelOpen) {
      return;
    }
    this._enable();
    this._filter();
  }

  /** Shows the box once the list is long enough, and moves focus into it. */
  private _enable(): void {
    const wasEnabled = this.enabled();
    // A list that shrinks while being searched keeps its box.
    this.enabled.set(this._select.options.length >= this.minOptions() || !!this.query());
    if (!this.enabled() || wasEnabled) {
      return;
    }
    this._cdr.detectChanges();
    this._onActiveChange();
    // On touch screens focus would pop the keyboard up over the list; there the user taps the box.
    if (!globalThis.matchMedia?.('(pointer: coarse)').matches) {
      this._focusBox();
    }
  }

  private _filter(): void {
    const query = this.query();
    this._hidden.clear();
    for (const option of this._select.options) {
      const visible = matchesSearch(option.viewValue, query);
      if (!visible) {
        this._hidden.add(option);
      }
      option._getHostElement().style.display = visible ? '' : 'none';
    }
    this.noMatch.set(this._hidden.size > 0 && this._hidden.size === this._select.options.length);
  }

  /** Makes Enter pick the first match. */
  private _highlightFirst(): void {
    const keys = this._select._keyManager;
    if (this.noMatch()) {
      keys.setActiveItem(-1);
    } else {
      keys.setFirstItemActive();
    }
    const panel = this._select.panel?.nativeElement as HTMLElement | undefined;
    if (panel) {
      panel.scrollTop = 0;
    }
    this._onActiveChange();
  }

  private _onActiveChange(): void {
    const active = this._select._keyManager.activeItem;
    this.activeId.set(active?.id ?? null);
    const panel = this._select.panel?.nativeElement as HTMLElement | undefined;
    if (!active || !panel || !this.enabled()) {
      return;
    }
    // The select scrolls an option to the top edge of the panel, which the sticky box covers.
    const covered = this._host.nativeElement.getBoundingClientRect().bottom - active._getHostElement().getBoundingClientRect().top;
    if (covered > 0) {
      panel.scrollTop -= covered;
    }
  }

  private _reset(): void {
    this.query.set('');
    this.enabled.set(false);
    this._filter();
  }

  /** The overlay stays invisible, so unfocusable, until it has been positioned: focus after that render. */
  private _focusBox(): void {
    afterNextRender({ read: () => this._box()?.nativeElement.focus({ preventScroll: true }) }, { injector: this._injector });
  }
}
