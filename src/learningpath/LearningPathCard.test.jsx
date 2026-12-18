import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { IntlProvider } from '@edx/frontend-platform/i18n';

import LearningPathCard from './LearningPathCard';

const mockPrefetch = jest.fn();

jest.mock('@edx/frontend-platform/config', () => ({ getConfig: () => ({}) }));
jest.mock('./data/queries', () => ({ usePrefetchLearningPathDetail: () => mockPrefetch }));

// A catalog as `useLearningPaths()` returns it (camelCased learner catalog plus the card fields).
const learningPath = (overrides = {}) => ({
  id: '6f1c5d0e-catalog',
  key: '6f1c5d0e-catalog',
  displayName: 'Onboarding',
  slug: 'acme-onboarding',
  partner: { id: 3, slug: 'ACME', name: 'ACME Corp' },
  numCourses: 4,
  status: null,
  isManager: false,
  minDate: null,
  maxDate: null,
  availableStartDate: '2027-02-01T12:00:00Z',
  availableEndDate: '2026-10-15T12:00:00Z',
  visibility: 'public',
  canJoin: true,
  joinBlocker: null,
  ...overrides,
});

const renderCard = (overrides) => render(
  <IntlProvider locale="en">
    <MemoryRouter>
      <LearningPathCard learningPath={learningPath(overrides)} />
    </MemoryRouter>
  </IntlProvider>,
);

const CATALOG_URL = '/ACME/catalog/acme-onboarding';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('LearningPathCard', () => {
  it('labels a catalog that can be joined without an invitation as self enrollment', () => {
    renderCard();

    expect(screen.getByText('Self Enrollment')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Catalog Info' })).toHaveAttribute('href', CATALOG_URL);
    expect(document.querySelector('.join-blocker')).toBeNull();
  });

  it('offers to accept a pending invitation that can be accepted', () => {
    renderCard({ status: 'Sent' });

    expect(screen.getByText('Pending Invitation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Accept Invitation' })).toHaveAttribute('href', `${CATALOG_URL}?open=true`);
    expect(document.querySelector('.join-blocker')).toBeNull();
  });

  it.each([
    ['invitation_required', null, 'An invitation is needed to join this catalog.'],
    ['email_domain_not_allowed', null, 'This catalog only accepts email addresses from certain domains, and yours is not one of them. Contact your training manager to request an invitation.'],
    ['account_not_activated', null, 'Activate your account to join this catalog: use the link in the activation email we sent you.'],
    ['not_started', null, 'You can join this catalog from Feb 1, 2027.'],
    ['ended', null, 'This catalog ended on Oct 15, 2026.'],
    ['user_limit_reached', null, 'This catalog has no seats available at the moment. Contact your training manager to request access.'],
    ['a_future_reason', null, 'You cannot join this catalog at the moment.'],
    ['user_limit_reached', 'Sent', 'This catalog has no seats available at the moment. Contact your training manager to request access.'],
    ['not_started', 'Sent', 'You can join this catalog from Feb 1, 2027.'],
  ])('does not offer to join for %s (status %s) and says why', (joinBlocker, status, message) => {
    renderCard({ status, canJoin: false, joinBlocker });

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText('Self Enrollment')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Accept Invitation' })).not.toBeInTheDocument();
    // The card still opens the catalog page, without asking to join.
    expect(screen.getByRole('link', { name: 'View Catalog Info' })).toHaveAttribute('href', CATALOG_URL);
  });

  it('shows a learner\'s catalog as active, with no reason', () => {
    renderCard({ status: 'Accepted', canJoin: false, joinBlocker: 'already_joined' });

    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the catalog' })).toHaveAttribute('href', CATALOG_URL);
    expect(document.querySelector('.join-blocker')).toBeNull();
  });

  it('prefetches the catalog page by its link on hover', () => {
    renderCard();

    fireEvent.mouseEnter(screen.getByRole('heading', { name: 'Onboarding' }).closest('.lp-card'));

    expect(mockPrefetch).toHaveBeenCalledWith('ACME', 'acme-onboarding');
  });
});
