import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { SelectSearchComponent } from 'CinemaLib';
import { TheaterContextService } from './theater-context.service';

/** The Admin's working-theater select in the topbar. The app root defers it, so mat-select stays out of the initial bundle. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'staff-theater-picker',
  standalone: true,
  imports: [MatSelectModule, SelectSearchComponent, TranslatePipe],
  templateUrl: './theater-picker.component.html',
  styleUrl: './theater-picker.component.scss',
})
export class TheaterPickerComponent {
  readonly theaterContext = inject(TheaterContextService);

  /** The shared "Cinema " brand prefix is dropped so the name stays readable in the narrow phone topbar. */
  pickerLabel(name: string | null | undefined): string {
    const full = name ?? '';
    return full.replace(/^Cinema\s+/i, '') || full;
  }
}
