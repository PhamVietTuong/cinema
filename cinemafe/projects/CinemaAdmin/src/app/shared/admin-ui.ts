import { SharedModule } from 'CinemaLib';
import { NgxDatatableModule } from '@swimlane/ngx-datatable';

/**
 * The UI a CinemaAdmin page imports, listed once instead of per component.
 *
 * Standalone components each declare their own `imports`, which would mean repeating the same
 * twenty Material symbols in all 54 admin pages. Spreading one of these arrays keeps that list in
 * a single place — `SharedModule` in CinemaLib — exactly as the feature NgModules used to, while
 * every page stays standalone.
 *
 * Two arrays, because the admin app has two page shapes: a list page and a dialog. Grouping them
 * this way is tighter than the old per-feature module, which handed the datatable to dialogs that
 * never render a table.
 *
 * A page still names anything it alone uses (a rich-text editor, a sibling tab component) next to
 * the spread.
 */

/** Dialogs and plain pages: Material, forms, router, i18n and CinemaLib's shared UI. */
export const ADMIN_UI = [SharedModule];

/** List pages: the above plus the ngx-datatable grid they are all built on. */
export const ADMIN_LIST_UI = [SharedModule, NgxDatatableModule];
