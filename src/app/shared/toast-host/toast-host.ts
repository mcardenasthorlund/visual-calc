import { Component, inject } from '@angular/core';
import { ToastService } from '../../core/services/toast.service';

@Component({
  selector: 'app-toast-host',
  templateUrl: './toast-host.html',
})
export class ToastHost {
  readonly toast = inject(ToastService);
}
