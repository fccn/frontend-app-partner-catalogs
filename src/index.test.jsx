import { initialize, subscribe } from '@edx/frontend-platform';
import { AxiosJwtAuthService } from '@edx/frontend-platform/auth';
import { MockAnalyticsService } from '@edx/frontend-platform/analytics';
import { MockLoggingService } from '@edx/frontend-platform/logging';

// A logged-out user who opens a catalog link (a Link only catalog is shared by its link) must come back
// to that catalog after logging in. The app asks frontend-platform to require a user; this runs the real
// platform `initialize` with the app's options and a logged-out user, and checks where login returns.

jest.mock('@edx/frontend-platform', () => ({
  ...jest.requireActual('@edx/frontend-platform'),
  initialize: jest.fn(),
  subscribe: jest.fn(),
}));
jest.mock('@edx/frontend-component-header', () => () => null);
jest.mock('@openedx/frontend-slot-footer', () => () => null);

const CATALOG_LINK = '/learning-paths/ACME/catalog/acme-onboarding?open=true';

let loginRedirects;

// The real auth service, with no logged-in user. It records the login URL that the real
// `redirectToLogin` would navigate to, instead of navigating (jsdom cannot).
class LoggedOutAuthService extends AxiosJwtAuthService {
  async fetchAuthenticatedUser() {
    this.setAuthenticatedUser(null);
    return null;
  }

  redirectToLogin(redirectUrl) {
    loginRedirects.push(this.getLoginRedirectUrl(redirectUrl));
  }
}

const loadAppOptions = () => {
  jest.isolateModules(() => {
    require('./index'); // eslint-disable-line global-require
  });
  expect(initialize).toHaveBeenCalledTimes(1);
  return initialize.mock.calls[0][0];
};

describe('app initialization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    loginRedirects = [];
    window.history.pushState({}, '', CATALOG_LINK);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('requires a logged-in user', () => {
    expect(loadAppOptions().requireAuthenticatedUser).toBe(true);
    expect(subscribe).toHaveBeenCalled();
  });

  it('sends a logged-out user who opens a catalog link to login, and back to the catalog after it', async () => {
    const { initialize: platformInitialize } = jest.requireActual('@edx/frontend-platform');

    await platformInitialize({
      ...loadAppOptions(),
      authService: LoggedOutAuthService,
      loggingService: MockLoggingService,
      analyticsService: MockAnalyticsService,
      externalScripts: [],
    });

    expect(loginRedirects).toEqual([
      `${process.env.LOGIN_URL}?next=${encodeURIComponent(`http://localhost${CATALOG_LINK}`)}`,
    ]);
  });
});
