import { Type } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';

export const HELP_SECTION_IDS = {
  OVERVIEW: 'OVERVIEW',
  REPORT_LIFECYCLE: 'REPORT_LIFECYCLE',
  REPORT_INTAKE: 'REPORT_INTAKE',
  INSPECTION_EXECUTION: 'INSPECTION_EXECUTION',
  APPROVALS: 'APPROVALS',
  CHILD_REPORTS: 'CHILD_REPORTS',
  STATISTICS: 'STATISTICS',
  SIGNATURES: 'SIGNATURES',
  EXPORTS: 'EXPORTS',
  FILES: 'FILES',
  EQUIPMENT: 'EQUIPMENT',
  CUSTOMER_PORTAL: 'CUSTOMER_PORTAL',
  TEMPLATES: 'TEMPLATES',
  ADMIN_OPERATIONS: 'ADMIN_OPERATIONS',
  OFFLINE_SYNC: 'OFFLINE_SYNC',
  ACCOUNT_SETTINGS: 'ACCOUNT_SETTINGS',
  LIMITS: 'LIMITS',
  REQUESTS: 'REQUESTS',
} as const;

export type HelpSectionId =
  (typeof HELP_SECTION_IDS)[keyof typeof HELP_SECTION_IDS];

export interface HelpSectionDefinition {
  id: HelpSectionId;
  component: Type<unknown>;
}

export interface RoleHelpDefinition {
  role: AppRole;
  sections: readonly HelpSectionId[];
}
