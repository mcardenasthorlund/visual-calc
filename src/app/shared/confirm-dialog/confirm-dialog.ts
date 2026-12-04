import { Component, inject } from '@angular/core';
import { ConfirmService } from '../../core/services/confirm.service';

@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.html',
})
export class ConfirmDialog {
  readonly confirm = inject(ConfirmService);

  constructor() {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.confirm.request()) {
        this.confirm.resolve(false);
      }
    });
  }
}
