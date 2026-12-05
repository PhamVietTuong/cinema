import { Component } from '@angular/core';
import { SharedModule } from 'CinemaLib';
import { SITE_CONFIG } from '../site-config';

/** Shared site footer — previously duplicated (with drifted content) across Home and the Movies list. */
@Component({
  selector: 'app-site-footer',
  standalone: true,
  imports: [SharedModule],
  templateUrl: './site-footer.component.html',
  styleUrl: './site-footer.component.scss',
})
export class SiteFooterComponent {
  /** Social icons come from SITE_CONFIG; an empty URL hides the icon instead of leaving a dead link. */
  readonly socials = [
    { key: 'facebook', label: 'Facebook', url: SITE_CONFIG.social.facebook },
    { key: 'instagram', label: 'Instagram', url: SITE_CONFIG.social.instagram },
    { key: 'youtube', label: 'YouTube', url: SITE_CONFIG.social.youtube },
    { key: 'tiktok', label: 'TikTok', url: SITE_CONFIG.social.tiktok },
  ].filter(s => !!s.url);
}
