import { Component, inject } from '@angular/core';
import { PwaService } from '../../core/services/pwa.service';
import { UiStore } from '../../core/services/ui-store';

@Component({
  selector: 'app-install-guide',
  templateUrl: './install-guide.html',
})
export class InstallGuide {
  readonly ui = inject(UiStore);
  readonly pwa = inject(PwaService);
}
