import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { CalcStore } from './core/services/calc-store';

const flushWorkspace = async (): Promise<boolean> => {
  await inject(CalcStore).flush();
  return true;
};

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
  },
  {
    path: 'account',
    loadComponent: () => import('./features/account/account').then((m) => m.Account),
  },
  {
    path: 'calc/:id',
    canDeactivate: [flushWorkspace],
    loadComponent: () => import('./features/workspace/workspace').then((m) => m.Workspace),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
