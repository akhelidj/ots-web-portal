import { Injectable } from '@angular/core';
import { APP_ROLES, AppRole } from '@portal/core/constants/app.constants';
import {
  HELP_SECTION_IDS,
  HelpSectionDefinition,
  HelpSectionId,
  RoleHelpDefinition,
} from '@portal/features/help/models/help.types';
import { HelpOverviewSectionComponent } from '@portal/features/help/components/sections/help-overview-section.component';
import { HelpReportLifecycleSectionComponent } from '@portal/features/help/components/sections/help-report-lifecycle-section.component';
import { HelpReportIntakeSectionComponent } from '@portal/features/help/components/sections/help-report-intake-section.component';
import { HelpInspectionExecutionSectionComponent } from '@portal/features/help/components/sections/help-inspection-execution-section.component';
import { HelpApprovalsSectionComponent } from '@portal/features/help/components/sections/help-approvals-section.component';
import { HelpChildReportsSectionComponent } from '@portal/features/help/components/sections/help-child-reports-section.component';
import { HelpStatisticsSectionComponent } from '@portal/features/help/components/sections/help-statistics-section.component';
import { HelpSignaturesSectionComponent } from '@portal/features/help/components/sections/help-signatures-section.component';
import { HelpExportsSectionComponent } from '@portal/features/help/components/sections/help-exports-section.component';
import { HelpFilesSectionComponent } from '@portal/features/help/components/sections/help-files-section.component';
import { HelpEquipmentSectionComponent } from '@portal/features/help/components/sections/help-equipment-section.component';
import { HelpCustomerPortalSectionComponent } from '@portal/features/help/components/sections/help-customer-portal-section.component';
import { HelpTemplatesSectionComponent } from '@portal/features/help/components/sections/help-templates-section.component';
import { HelpAdminOperationsSectionComponent } from '@portal/features/help/components/sections/help-admin-operations-section.component';
import { HelpOfflineSyncSectionComponent } from '@portal/features/help/components/sections/help-offline-sync-section.component';
import { HelpAccountSettingsSectionComponent } from '@portal/features/help/components/sections/help-account-settings-section.component';
import { HelpLimitsSectionComponent } from '@portal/features/help/components/sections/help-limits-section.component';
import { HelpRequestsSectionComponent } from '@portal/features/help/components/sections/help-requests-section.component';

const SECTION_REGISTRY: Readonly<Record<HelpSectionId, HelpSectionDefinition>> =
  {
    [HELP_SECTION_IDS.OVERVIEW]: {
      id: HELP_SECTION_IDS.OVERVIEW,
      component: HelpOverviewSectionComponent,
    },
    [HELP_SECTION_IDS.REPORT_LIFECYCLE]: {
      id: HELP_SECTION_IDS.REPORT_LIFECYCLE,
      component: HelpReportLifecycleSectionComponent,
    },
    [HELP_SECTION_IDS.REPORT_INTAKE]: {
      id: HELP_SECTION_IDS.REPORT_INTAKE,
      component: HelpReportIntakeSectionComponent,
    },
    [HELP_SECTION_IDS.INSPECTION_EXECUTION]: {
      id: HELP_SECTION_IDS.INSPECTION_EXECUTION,
      component: HelpInspectionExecutionSectionComponent,
    },
    [HELP_SECTION_IDS.APPROVALS]: {
      id: HELP_SECTION_IDS.APPROVALS,
      component: HelpApprovalsSectionComponent,
    },
    [HELP_SECTION_IDS.CHILD_REPORTS]: {
      id: HELP_SECTION_IDS.CHILD_REPORTS,
      component: HelpChildReportsSectionComponent,
    },
    [HELP_SECTION_IDS.STATISTICS]: {
      id: HELP_SECTION_IDS.STATISTICS,
      component: HelpStatisticsSectionComponent,
    },
    [HELP_SECTION_IDS.SIGNATURES]: {
      id: HELP_SECTION_IDS.SIGNATURES,
      component: HelpSignaturesSectionComponent,
    },
    [HELP_SECTION_IDS.EXPORTS]: {
      id: HELP_SECTION_IDS.EXPORTS,
      component: HelpExportsSectionComponent,
    },
    [HELP_SECTION_IDS.FILES]: {
      id: HELP_SECTION_IDS.FILES,
      component: HelpFilesSectionComponent,
    },
    [HELP_SECTION_IDS.EQUIPMENT]: {
      id: HELP_SECTION_IDS.EQUIPMENT,
      component: HelpEquipmentSectionComponent,
    },
    [HELP_SECTION_IDS.CUSTOMER_PORTAL]: {
      id: HELP_SECTION_IDS.CUSTOMER_PORTAL,
      component: HelpCustomerPortalSectionComponent,
    },
    [HELP_SECTION_IDS.TEMPLATES]: {
      id: HELP_SECTION_IDS.TEMPLATES,
      component: HelpTemplatesSectionComponent,
    },
    [HELP_SECTION_IDS.ADMIN_OPERATIONS]: {
      id: HELP_SECTION_IDS.ADMIN_OPERATIONS,
      component: HelpAdminOperationsSectionComponent,
    },
    [HELP_SECTION_IDS.OFFLINE_SYNC]: {
      id: HELP_SECTION_IDS.OFFLINE_SYNC,
      component: HelpOfflineSyncSectionComponent,
    },
    [HELP_SECTION_IDS.ACCOUNT_SETTINGS]: {
      id: HELP_SECTION_IDS.ACCOUNT_SETTINGS,
      component: HelpAccountSettingsSectionComponent,
    },
    [HELP_SECTION_IDS.LIMITS]: {
      id: HELP_SECTION_IDS.LIMITS,
      component: HelpLimitsSectionComponent,
    },
    [HELP_SECTION_IDS.REQUESTS]: {
      id: HELP_SECTION_IDS.REQUESTS,
      component: HelpRequestsSectionComponent,
    },
  };

const ROLE_HELP_DEFINITIONS: readonly RoleHelpDefinition[] = [
  {
    role: APP_ROLES.ADMIN,
    sections: [
      HELP_SECTION_IDS.OVERVIEW,
      HELP_SECTION_IDS.REPORT_LIFECYCLE,
      HELP_SECTION_IDS.REPORT_INTAKE,
      HELP_SECTION_IDS.INSPECTION_EXECUTION,
      HELP_SECTION_IDS.APPROVALS,
      HELP_SECTION_IDS.CHILD_REPORTS,
      HELP_SECTION_IDS.STATISTICS,
      HELP_SECTION_IDS.SIGNATURES,
      HELP_SECTION_IDS.EXPORTS,
      HELP_SECTION_IDS.FILES,
      HELP_SECTION_IDS.EQUIPMENT,
      HELP_SECTION_IDS.TEMPLATES,
      HELP_SECTION_IDS.ADMIN_OPERATIONS,
      HELP_SECTION_IDS.OFFLINE_SYNC,
      HELP_SECTION_IDS.ACCOUNT_SETTINGS,
      HELP_SECTION_IDS.LIMITS,
      HELP_SECTION_IDS.REQUESTS,
    ],
  },
  {
    role: APP_ROLES.SUPERVISOR,
    sections: [
      HELP_SECTION_IDS.OVERVIEW,
      HELP_SECTION_IDS.REPORT_LIFECYCLE,
      HELP_SECTION_IDS.REPORT_INTAKE,
      HELP_SECTION_IDS.INSPECTION_EXECUTION,
      HELP_SECTION_IDS.APPROVALS,
      HELP_SECTION_IDS.CHILD_REPORTS,
      HELP_SECTION_IDS.STATISTICS,
      HELP_SECTION_IDS.SIGNATURES,
      HELP_SECTION_IDS.EXPORTS,
      HELP_SECTION_IDS.FILES,
      HELP_SECTION_IDS.EQUIPMENT,
      HELP_SECTION_IDS.TEMPLATES,
      HELP_SECTION_IDS.OFFLINE_SYNC,
      HELP_SECTION_IDS.ACCOUNT_SETTINGS,
      HELP_SECTION_IDS.LIMITS,
      HELP_SECTION_IDS.REQUESTS,
    ],
  },
  {
    role: APP_ROLES.RECEIVER,
    sections: [
      HELP_SECTION_IDS.OVERVIEW,
      HELP_SECTION_IDS.REPORT_LIFECYCLE,
      HELP_SECTION_IDS.REPORT_INTAKE,
      HELP_SECTION_IDS.FILES,
      HELP_SECTION_IDS.EQUIPMENT,
      HELP_SECTION_IDS.OFFLINE_SYNC,
      HELP_SECTION_IDS.ACCOUNT_SETTINGS,
      HELP_SECTION_IDS.LIMITS,
    ],
  },
  {
    role: APP_ROLES.INSPECTOR,
    sections: [
      HELP_SECTION_IDS.OVERVIEW,
      HELP_SECTION_IDS.REPORT_LIFECYCLE,
      HELP_SECTION_IDS.INSPECTION_EXECUTION,
      HELP_SECTION_IDS.APPROVALS,
      HELP_SECTION_IDS.CHILD_REPORTS,
      HELP_SECTION_IDS.STATISTICS,
      HELP_SECTION_IDS.SIGNATURES,
      HELP_SECTION_IDS.FILES,
      HELP_SECTION_IDS.EQUIPMENT,
      HELP_SECTION_IDS.OFFLINE_SYNC,
      HELP_SECTION_IDS.ACCOUNT_SETTINGS,
      HELP_SECTION_IDS.LIMITS,
    ],
  },
  {
    role: APP_ROLES.CUSTOMER,
    sections: [
      HELP_SECTION_IDS.OVERVIEW,
      HELP_SECTION_IDS.CUSTOMER_PORTAL,
      HELP_SECTION_IDS.REPORT_LIFECYCLE,
      HELP_SECTION_IDS.CHILD_REPORTS,
      HELP_SECTION_IDS.STATISTICS,
      HELP_SECTION_IDS.SIGNATURES,
      HELP_SECTION_IDS.EXPORTS,
      HELP_SECTION_IDS.OFFLINE_SYNC,
      HELP_SECTION_IDS.ACCOUNT_SETTINGS,
    ],
  },
];

@Injectable({ providedIn: 'root' })
export class HelpContentService {
  public isAppRole(value: string): value is AppRole {
    return (
      value === APP_ROLES.ADMIN ||
      value === APP_ROLES.RECEIVER ||
      value === APP_ROLES.INSPECTOR ||
      value === APP_ROLES.SUPERVISOR ||
      value === APP_ROLES.CUSTOMER
    );
  }

  public getSectionsForRole(role: AppRole): HelpSectionDefinition[] {
    const roleDef = ROLE_HELP_DEFINITIONS.find(
      (definition) => definition.role === role,
    );
    if (!roleDef) {
      return [];
    }

    return roleDef.sections.map((sectionId) => SECTION_REGISTRY[sectionId]);
  }
}
