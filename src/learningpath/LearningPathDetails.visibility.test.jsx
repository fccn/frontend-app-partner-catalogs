import '@testing-library/jest-dom';
import {
  fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntlProvider } from '@edx/frontend-platform/i18n';
import { getAuthenticatedHttpClient } from '@edx/frontend-platform/auth';

import { ToastProvider } from '../hooks/useToast';
import LearningPathDetailPage from './LearningPathDetails';

// The page runs with the real queries and API module; only the HTTP client is mocked, answering as the
// openedx-corporate learner API does (fccn/nau-technical#1152 API contract, snake_case on the wire).
jest.mock('@edx/frontend-platform/auth', () => ({
  getAuthenticatedHttpClient: jest.fn(),
  getAuthenticatedUser: jest.fn(() => ({ username: 'learner', administrator: false })),
}));

jest.mock('@edx/frontend-platform', () => ({
  getConfig: () => ({ LMS_BASE_URL: 'http://lms.test' }),
  camelCaseObject: jest.requireActual('@edx/frontend-platform/utils').camelCaseObject,
}));

jest.mock('./progress', () => ({ CoursesWithProgressList: () => null }));

const API = 'http://lms.test/partner_catalog/api/v1';
const LIST_URL = `${API}/catalogs/`;
const BY_LINK_URL = `${API}/catalogs/by-link/ACME/acme-onboarding/`;
const ENROLL_URL = `${API}/catalogs/6f1c5d0e-catalog/enroll/`;

const MESSAGES = {
  invitationRequired: 'An invitation is needed to join this catalog.',
  emailDomainNotAllowed: 'This catalog only accepts email addresses from certain domains, and yours is not one of them. Contact your training manager to request an invitation.',
  accountNotActivated: 'Activate your account to join this catalog: use the link in the activation email we sent you.',
  userLimitReached: 'This catalog has no seats available at the moment. Contact your training manager to request access.',
  unavailable: 'You cannot join this catalog at the moment.',
  notFound: 'This catalog does not exist, or you need an invitation to open it.',
  failedToLoad: 'Failed to load detail',
};

const catalog = (overrides = {}) => ({
  id: '6f1c5d0e-catalog',
  name: 'Onboarding',
  slug: 'acme-onboarding',
  partner: {
    id: 3, slug: 'ACME', name: 'ACME Corp', homepage_url: null, logo: null,
  },
  image: null,
  is_self_enrollment: true,
  available_start_date: '2026-11-01T12:00:00Z',
  available_end_date: '2027-11-01T12:00:00Z',
  authorization_message: null,
  user_limit: 0,
  course_enrollments_limit: 0,
  courses: 0,
  status: null,
  is_manager: false,
  steps: [],
  visibility: 'public',
  can_join: true,
  join_blocker: null,
  ...overrides,
});

const httpError = (status, data) => Object.assign(
  new Error(`Request failed with status code ${status}`),
  { response: { status, data } },
);

const mockHttpClient = { get: jest.fn(), post: jest.fn() };

// `byLink` answers the catalog link: a catalog object, a function returning one (to change it between
// requests), or an error to throw. The user's list never contains the catalog.
let byLink;
const setUpApi = (answer) => {
  byLink = answer;
  mockHttpClient.get.mockImplementation(async (url) => {
    if (url === BY_LINK_URL) {
      const value = typeof byLink === 'function' ? byLink() : byLink;
      if (value instanceof Error) { throw value; }
      return { data: value };
    }
    if (url === LIST_URL) { return { data: [] }; }
    if (url.includes('/api/organizations/')) { return { data: { results: [], next: null } }; }
    throw new Error(`Unexpected GET ${url}`);
  });
};

const getCalls = (url) => mockHttpClient.get.mock.calls.filter(([calledUrl]) => calledUrl === url);

const renderPage = (path = '/ACME/catalog/acme-onboarding') => {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <IntlProvider locale="en">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/" element={<p>My catalogs</p>} />
              <Route path="/:org/catalog/:key/*" element={<LearningPathDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </IntlProvider>,
  );
};

const joinButton = () => screen.queryByRole('button', { name: 'Self Enrollment' });
const acceptButton = () => screen.queryByRole('button', { name: 'Accept the invitation' });

beforeEach(() => {
  jest.clearAllMocks();
  getAuthenticatedHttpClient.mockReturnValue(mockHttpClient);
  // The page scrolls to the top on mount; jsdom does not implement it.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  window.scrollTo.mockRestore();
});

describe('LearningPathDetailPage opened by its link', () => {
  it.each(['public', 'link_only'])('opens a %s catalog that is not in the user\'s list', async (visibility) => {
    setUpApi(catalog({ visibility }));
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Onboarding' })).toBeInTheDocument();
    expect(joinButton()).toBeInTheDocument();
    expect(getCalls(BY_LINK_URL)).toHaveLength(1);
    // The link is not resolved by searching the user's list of catalogs any more.
    expect(getCalls(LIST_URL)).toHaveLength(0);
  });

  it('says the catalog cannot be opened when the link answers 404 (invitation_only, or missing)', async () => {
    setUpApi(httpError(404, { detail: 'Not found.', code: 'not_found' }));
    renderPage();

    expect(await screen.findByText(MESSAGES.notFound)).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.failedToLoad)).not.toBeInTheDocument();
    expect(joinButton()).not.toBeInTheDocument();
    const backLink = screen.getByRole('link', { name: 'Back to My Catalogs' });
    expect(backLink).toHaveAttribute('href', '/');
    // Navigation first, then the message, as on the catalog page.
    expect(backLink.compareDocumentPosition(screen.getByText(MESSAGES.notFound)))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // A 404 does not change by asking again.
    expect(getCalls(BY_LINK_URL)).toHaveLength(1);
  });

  it('keeps the generic message for other errors', async () => {
    setUpApi(httpError(500, {}));
    renderPage();

    expect(await screen.findByText(MESSAGES.failedToLoad, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByText(MESSAGES.notFound)).not.toBeInTheDocument();
  });
});

describe('LearningPathDetailPage when the catalog cannot be joined', () => {
  it.each([
    ['invitation_required', null, MESSAGES.invitationRequired],
    ['email_domain_not_allowed', null, MESSAGES.emailDomainNotAllowed],
    ['account_not_activated', null, MESSAGES.accountNotActivated],
    ['not_started', null, 'You can join this catalog from Feb 1, 2027.'],
    ['ended', null, 'This catalog ended on Oct 15, 2026.'],
    ['user_limit_reached', null, MESSAGES.userLimitReached],
    ['a_future_reason', null, MESSAGES.unavailable],
    ['user_limit_reached', 'Sent', MESSAGES.userLimitReached],
    ['ended', 'Sent', 'This catalog ended on Oct 15, 2026.'],
  ])('does not offer to join for %s (status %s) and says why', async (joinBlocker, status, message) => {
    setUpApi(catalog({
      status,
      can_join: false,
      join_blocker: joinBlocker,
      available_start_date: '2027-02-01T12:00:00Z',
      available_end_date: '2026-10-15T12:00:00Z',
    }));
    renderPage();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(joinButton()).not.toBeInTheDocument();
    expect(acceptButton()).not.toBeInTheDocument();
    // A catalog that cannot be joined is not labelled as a self-enrollment one.
    expect(screen.queryByText('Self Enrollment')).not.toBeInTheDocument();
    if (status === 'Sent') {
      expect(screen.getByText('Pending Invitation')).toBeInTheDocument();
    }
  });

  it('shows a learner as active, with no join button and no reason', async () => {
    setUpApi(catalog({ status: 'Accepted', can_join: false, join_blocker: 'already_joined' }));
    renderPage();

    expect(await screen.findByText('Active')).toBeInTheDocument();
    expect(joinButton()).not.toBeInTheDocument();
    expect(acceptButton()).not.toBeInTheDocument();
    expect(document.querySelector('.join-blocker')).toBeNull();
  });

  it('offers to accept a pending invitation that can be accepted', async () => {
    setUpApi(catalog({ status: 'Sent', is_self_enrollment: false, visibility: 'invitation_only' }));
    renderPage();

    expect(await screen.findByRole('button', { name: 'Accept the invitation' })).toBeInTheDocument();
    expect(screen.getByText('Pending Invitation')).toBeInTheDocument();
    expect(document.querySelector('.join-blocker')).toBeNull();
  });

  it('does not open the data sharing dialog from ?open=true when the catalog cannot be joined', async () => {
    setUpApi(catalog({ status: 'Sent', can_join: false, join_blocker: 'ended' }));
    renderPage('/ACME/catalog/acme-onboarding?open=true');

    expect(await screen.findByRole('heading', { name: 'Onboarding' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow and Continue' })).not.toBeInTheDocument();
  });

  it('opens the data sharing dialog from ?open=true once the catalog has loaded and can be joined', async () => {
    setUpApi(catalog({ status: 'Sent' }));
    renderPage('/ACME/catalog/acme-onboarding?open=true');

    expect(await screen.findByRole('button', { name: 'Allow and Continue' })).toBeInTheDocument();
  });
});

describe('LearningPathDetailPage joining', () => {
  const join = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Self Enrollment' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Allow and Continue' }));
  };

  it('joins a catalog opened by its link, with the id the link returned', async () => {
    let joined = false;
    setUpApi(() => (joined
      ? catalog({ status: 'Accepted', can_join: false, join_blocker: 'already_joined' })
      : catalog({ visibility: 'link_only' })));
    mockHttpClient.post.mockImplementation(async () => { joined = true; return { data: {} }; });
    renderPage();

    await join();

    await waitFor(() => expect(joinButton()).not.toBeInTheDocument());
    expect(mockHttpClient.post).toHaveBeenCalledWith(ENROLL_URL);
    expect(screen.getByText('Active')).toBeInTheDocument();
    // The catalog is refreshed from the server after joining.
    await waitFor(() => expect(getCalls(BY_LINK_URL)).toHaveLength(2));
  });

  it('says an invitation is needed when joining answers 403 invitation_required, and stops offering it', async () => {
    let refused = false;
    setUpApi(() => (refused
      ? catalog({ is_self_enrollment: false, can_join: false, join_blocker: 'invitation_required' })
      : catalog()));
    mockHttpClient.post.mockImplementation(async () => {
      refused = true;
      throw httpError(403, { detail: 'Untranslated backend text', code: 'invitation_required' });
    });
    renderPage();

    await join();

    // Once in the toast and, after the catalog is refreshed, once on the page instead of the button.
    await waitFor(() => expect(screen.getAllByText(MESSAGES.invitationRequired)).toHaveLength(2));
    expect(joinButton()).not.toBeInTheDocument();
    expect(screen.queryByText('Untranslated backend text')).not.toBeInTheDocument();
    expect(mockHttpClient.post).toHaveBeenCalledWith(ENROLL_URL);
  });
});
