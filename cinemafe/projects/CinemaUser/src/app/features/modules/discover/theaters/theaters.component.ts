import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ChangeDetectorRef, Component, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { SharedModule, CinemaServiceAgent, LookupCacheService } from 'CinemaLib';

import { RevealOnScrollDirective } from '../../../../shared/reveal-on-scroll.directive';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-theaters',
  standalone: true,
  imports: [SharedModule, RevealOnScrollDirective],
  templateUrl: './theaters.component.html',
  styleUrl: './theaters.component.scss',
})
export class TheatersComponent implements OnInit {
  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _cdr = inject(ChangeDetectorRef);
  private _translate = inject(TranslateService);
  private _sanitizer = inject(DomSanitizer);

  /** Ids of theaters whose map the user opened; the iframe is only created then (keeps the page light). */
  private _openMaps = new Set<string>();
  private _mapUrls = new Map<string, SafeResourceUrl>();

  theaters: CinemaServiceAgent.TheaterDTO[] = [];
  city = '';
  loading = true;

  locating = false;
  geoError = '';
  private _lat?: number;
  private _lng?: number;

  private readonly _lookup = inject(LookupCacheService);

  ngOnInit(): void {
    this._lookup.theaters()
      .subscribe({
        next: r => { this.theaters = r.results ?? []; this.loading = false; this._cdr.markForCheck(); },
        error: () => { this.loading = false; this._cdr.markForCheck(); },
      });
  }

  get cities(): string[] {
    return [...new Set(this.theaters.map(t => t.city ?? '').filter(Boolean))];
  }

  get hasLocation(): boolean { return this._lat != null && this._lng != null; }

  get filtered(): CinemaServiceAgent.TheaterDTO[] {
    const list = this.city ? this.theaters.filter(t => t.city === this.city) : [...this.theaters];
    if (this.hasLocation) {
      // Theaters with a known distance first, nearest → farthest.
      list.sort((a, b) => {
        const da = this.distanceKm(a); const db = this.distanceKm(b);
        if (da == null) return db == null ? 0 : 1;
        if (db == null) return -1;
        return da - db;
      });
    }
    return list;
  }

  /** Great-circle distance (km) from the user to a theater, or null if unknown. */
  distanceKm(t: CinemaServiceAgent.TheaterDTO): number | null {
    if (this._lat == null || this._lng == null || t.latitude == null || t.longitude == null) { return null; }
    const R = 6371;
    const dLat = (t.latitude - this._lat) * Math.PI / 180;
    const dLng = (t.longitude - this._lng) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(this._lat * Math.PI / 180) * Math.cos(t.latitude * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  findNearest(): void {
    if (!navigator.geolocation) { this.geoError = this._translate.instant('theaters.geoNotSupported'); return; }
    this.locating = true; this.geoError = '';
    navigator.geolocation.getCurrentPosition(
      pos => { this._lat = pos.coords.latitude; this._lng = pos.coords.longitude; this.locating = false; this._cdr.markForCheck(); },
      () => { this.locating = false; this.geoError = this._translate.instant('theaters.geoFailed'); this._cdr.markForCheck(); },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  /** Place query for Google Maps: exact coordinates when known, otherwise the address (+ city). */
  private _mapQuery(t: CinemaServiceAgent.TheaterDTO): string {
    if (t.latitude != null && t.longitude != null) { return `${t.latitude},${t.longitude}`; }
    return [t.name, t.address, t.city].filter(Boolean).join(', ');
  }

  hasMapTarget(t: CinemaServiceAgent.TheaterDTO): boolean {
    return (t.latitude != null && t.longitude != null) || !!t.address;
  }

  isMapOpen(t: CinemaServiceAgent.TheaterDTO): boolean { return !!t.id && this._openMaps.has(t.id); }

  toggleMap(t: CinemaServiceAgent.TheaterDTO): void {
    if (!t.id) { return; }
    if (this._openMaps.has(t.id)) {
      this._openMaps.delete(t.id);
    } else {
      this._openMaps.add(t.id);
    }
    this._cdr.markForCheck();
  }

  /**
   * Embed URL for the iframe. The host is fixed and the query is URI-encoded, so only a Google Maps URL can ever be
   * trusted here; the sanitizer bypass is applied to that constructed string, never to raw data.
   */
  mapUrl(t: CinemaServiceAgent.TheaterDTO): SafeResourceUrl | null {
    if (!t.id || !this.hasMapTarget(t)) { return null; }
    let url = this._mapUrls.get(t.id);
    if (!url) {
      url = this._sanitizer.bypassSecurityTrustResourceUrl(
        `https://maps.google.com/maps?q=${encodeURIComponent(this._mapQuery(t))}&z=15&output=embed`);
      this._mapUrls.set(t.id, url);
    }
    return url;
  }

  /** Plain https URL opened in a new tab (rel=noopener in the template). */
  directionsUrl(t: CinemaServiceAgent.TheaterDTO): string {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(this._mapQuery(t))}`;
  }
}
