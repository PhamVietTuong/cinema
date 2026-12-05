import { ChangeDetectorRef, Component, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import { Store } from '@ngrx/store';
import { take } from 'rxjs';
import { SharedModule, CinemaServiceAgent, IdentityServiceAgent, selectIsAuthenticated } from 'CinemaLib';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-membership',
  standalone: true,
  imports: [SharedModule],
  templateUrl: './membership.component.html',
  styleUrl: './membership.component.scss',
})
export class MembershipComponent implements OnInit {
  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _identity = inject(IdentityServiceAgent.HttpService);
  private _store = inject(Store);
  private _cdr = inject(ChangeDetectorRef);

  tiers: CinemaServiceAgent.MemberShipDTO[] = [];
  loading = true;
  /** Logged-in user's loyalty points; null when anonymous or the profile could not be loaded. */
  points: number | null = null;

  readonly perks = [
    'membership.perkEarnPoints',
    'membership.perkBirthday',
    'membership.perkEarlyBooking',
  ];

  ngOnInit(): void {
    this._store.select(selectIsAuthenticated).pipe(take(1)).subscribe(isAuthenticated => {
      if (!isAuthenticated) { return; }
      this._identity.getProfile().subscribe({
        next: u => { this.points = u.points ?? 0; this._cdr.markForCheck(); },
        error: () => this._cdr.markForCheck(),
      });
    });
    this._cinema.getMemberShips(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 50 }))
      .subscribe({
        next: r => {
          this.tiers = (r.results ?? []).slice().sort((a, b) => (a.minPoints ?? 0) - (b.minPoints ?? 0));
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => { this.loading = false; this._cdr.markForCheck(); },
      });
  }

  /** The middle tier is visually highlighted as "popular". */
  isFeatured(i: number): boolean {
    return this.tiers.length > 2 && i === Math.floor(this.tiers.length / 2);
  }

  /** Highest tier whose MinPoints the balance reaches (mirrors the server's re-evaluation), or null below the first tier. */
  get currentTier(): CinemaServiceAgent.MemberShipDTO | null {
    if (this.points == null) { return null; }
    let found: CinemaServiceAgent.MemberShipDTO | null = null;
    for (const t of this.tiers) {
      if ((t.minPoints ?? 0) <= this.points) { found = t; }
    }
    return found;
  }

  /** The first tier above the balance, or null when already at the top. */
  get nextTier(): CinemaServiceAgent.MemberShipDTO | null {
    if (this.points == null) { return null; }
    return this.tiers.find(t => (t.minPoints ?? 0) > this.points!) ?? null;
  }

  get pointsToNext(): number {
    const next = this.nextTier;
    return next && this.points != null ? Math.max(0, (next.minPoints ?? 0) - this.points) : 0;
  }

  /** Progress (0-100) between the current tier's MinPoints and the next tier's MinPoints. */
  get progressPercent(): number {
    const next = this.nextTier;
    if (!next || this.points == null) { return 100; }
    const from = this.currentTier?.minPoints ?? 0;
    const span = (next.minPoints ?? 0) - from;
    return span <= 0 ? 0 : Math.min(100, Math.max(0, Math.round(((this.points - from) / span) * 100)));
  }
}
