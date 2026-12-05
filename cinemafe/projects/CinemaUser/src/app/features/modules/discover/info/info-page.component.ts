import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { SharedModule } from 'CinemaLib';
import { SITE_CONFIG } from '../../../../shared/site-config';

export type InfoPageKind = 'terms' | 'privacy' | 'faq' | 'contact';

interface InfoPage {
  title: string;
  sub: string;
  sections?: { h: string; p: string[] }[];
  items?: { q: string; a: string }[];
}

/** Static routed pages reached from the footer: Terms of Use, Privacy Policy, FAQ (support center) and Contact. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-info-page',
  standalone: true,
  imports: [SharedModule],
  templateUrl: './info-page.component.html',
  styleUrl: './info-page.component.scss',
})
export class InfoPageComponent {
  readonly kind: InfoPageKind = inject(ActivatedRoute).snapshot.data['kind'];
  readonly contact = SITE_CONFIG.contact;
  readonly ns = `info.${this.kind}`;
  readonly hotlineHref = 'tel:' + this.contact.hotline.replace(/\s/g, '');
  /** The namespace object for this page (title, sub, sections / items) follows the active language. */
  readonly page$ = inject(TranslateService).stream(this.ns) as Observable<InfoPage>;
}
