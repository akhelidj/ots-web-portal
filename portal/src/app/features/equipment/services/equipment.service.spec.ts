/**
 * The equipment inventory client (ADR-0014): how the picker groups the list, and that it
 * keeps working offline from the last copy this device fetched (per tenant).
 */
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { environment } from '@app-env/environment';
import { SessionService } from '@portal/core/auth/services/session.service';
import {
  EquipmentService,
  Tool,
  ToolCategory,
  UNCATEGORISED_LABEL,
} from './equipment.service';

const category = (over: Partial<ToolCategory>): ToolCategory => ({
  id: 'c1',
  name: 'Gauges',
  isActive: true,
  version: 1,
  ...over,
});

const tool = (over: Partial<Tool>): Tool => ({
  id: 't1',
  name: 'OD gauge',
  number: '',
  categoryId: null,
  isActive: true,
  version: 1,
  ...over,
});

describe('EquipmentService', () => {
  const tenantId = signal('tenant-a');
  let http: HttpTestingController;
  let service: EquipmentService;
  const url = `${environment.apiUrl}/equipment`;

  beforeEach(() => {
    localStorage.clear();
    tenantId.set('tenant-a');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionService,
          useValue: { profile: () => ({ tenantId: tenantId() }) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(EquipmentService);
  });

  afterEach(() => http.verify());

  async function loadWith(inventory: {
    categories: ToolCategory[];
    tools: Tool[];
  }) {
    const loading = service.load();
    http.expectOne(url).flush(inventory);
    await loading;
  }

  it('groups active tools by category, alphabetically, uncategorised last', async () => {
    await loadWith({
      categories: [
        category({ id: 'cz', name: 'Thread gauges' }),
        category({ id: 'ca', name: 'Calipers' }),
      ],
      tools: [
        tool({ id: '1', name: 'Loose tool' }),
        tool({ id: '2', name: 'T-1', categoryId: 'cz' }),
        tool({ id: '3', name: 'C-1', categoryId: 'ca' }),
      ],
    });

    expect(service.pickerGroups().map((g) => g.label)).toEqual([
      'Calipers',
      'Thread gauges',
      UNCATEGORISED_LABEL,
    ]);
  });

  it('leaves out inactive tools, tools of an inactive category, and empty groups', async () => {
    await loadWith({
      categories: [
        category({ id: 'on', name: 'On' }),
        category({ id: 'off', name: 'Off', isActive: false }),
      ],
      tools: [
        tool({ id: '1', name: 'Kept', categoryId: 'on' }),
        tool({ id: '2', name: 'Retired', categoryId: 'on', isActive: false }),
        tool({ id: '3', name: 'Hidden by category', categoryId: 'off' }),
      ],
    });

    const groups = service.pickerGroups();
    expect(groups).toHaveLength(1);
    expect(groups[0].tools.map((t) => t.name)).toEqual(['Kept']);
  });

  it('offers a tool that lists several numbers once per number, a single or empty number as is', async () => {
    await loadWith({
      categories: [],
      tools: [
        tool({ id: 'multi', name: 'OD gauge', number: 'A1; B2;;C3' }),
        tool({ id: 'one', name: 'Caliper', number: 'SN-1' }),
        tool({ id: 'none', name: 'Ruler', number: '' }),
      ],
    });

    const offered = service
      .pickerGroups()
      .flatMap((g) => g.tools.map((t) => [t.id, t.name, t.number]));
    expect(offered).toEqual([
      ['multi::A1', 'OD gauge', 'A1'],
      ['multi::B2', 'OD gauge', 'B2'],
      ['multi::C3', 'OD gauge', 'C3'],
      ['one', 'Caliper', 'SN-1'],
      ['none', 'Ruler', ''],
    ]);
  });

  it('falls back to the last fetched inventory when the request fails', async () => {
    await loadWith({ categories: [], tools: [tool({ name: 'Cached tool' })] });

    // A fresh service instance (page reload) that cannot reach the API.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionService,
          useValue: { profile: () => ({ tenantId: tenantId() }) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(EquipmentService);

    const loading = service.load();
    http
      .expectOne(url)
      .error(new ProgressEvent('error'), { status: 0, statusText: 'offline' });
    await loading;

    expect(service.tools().map((t) => t.name)).toEqual(['Cached tool']);
    expect(service.loaded()).toBe(true);
  });

  it('never serves one tenant’s cached inventory to another', async () => {
    await loadWith({ categories: [], tools: [tool({ name: 'A only' })] });

    tenantId.set('tenant-b');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionService,
          useValue: { profile: () => ({ tenantId: tenantId() }) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(EquipmentService);

    const loading = service.load();
    http
      .expectOne(url)
      .error(new ProgressEvent('error'), { status: 0, statusText: 'offline' });
    await loading;

    expect(service.tools()).toEqual([]);
  });

  it('sends the version the user last saw on an update, then reloads', async () => {
    const target = tool({ id: 't9', version: 4 });
    const updating = service.updateTool(target, { isActive: false });

    const patch = http.expectOne(`${url}/tools/t9`);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ version: 4, isActive: false });
    patch.flush({ ...target, isActive: false, version: 5 });
    await Promise.resolve();
    http.expectOne(url).flush({ categories: [], tools: [] });
    await updating;
  });

  it('omits categoryId on create when none is chosen', async () => {
    const creating = service.createTool({
      name: 'T',
      number: '',
      categoryId: null,
    });
    const post = http.expectOne(`${url}/tools`);
    expect(post.request.body).toEqual({ name: 'T', number: '' });
    post.flush(tool({}));
    await Promise.resolve();
    http.expectOne(url).flush({ categories: [], tools: [] });
    await creating;
  });
});
