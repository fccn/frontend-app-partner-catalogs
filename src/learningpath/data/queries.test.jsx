import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getAuthenticatedHttpClient } from '@edx/frontend-platform/auth';

import {
  useCatalogCourses,
  useDeclineInvitation,
  useEnrollCourse,
  useEnrollLearningPath,
  useLearningPathDetail,
  usePrefetchLearningPathDetail,
  QUERY_KEYS,
} from './queries';

jest.mock('@edx/frontend-platform/auth', () => ({
  getAuthenticatedHttpClient: jest.fn(),
  getAuthenticatedUser: jest.fn(() => ({ username: 'testuser', administrator: false })),
}));

jest.mock('@edx/frontend-platform', () => ({
  getConfig: jest.fn(() => ({ LMS_BASE_URL: 'http://localhost:8000' })),
  camelCaseObject: jest.fn((obj) => obj),
}));

const mockHttpClient = {
  get: jest.fn(),
  post: jest.fn(),
};

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // eslint-disable-next-line react/prop-types
  const Wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { Wrapper, queryClient };
};

beforeEach(() => {
  jest.clearAllMocks();
  getAuthenticatedHttpClient.mockReturnValue(mockHttpClient);
});

describe('useCatalogCourses', () => {
  it('uses CATALOG_COURSES query key, not COURSE_ENROLLMENT_STATUS', async () => {
    const learningPathId = '42';
    const mockCourses = [
      { courseRun: { id: 'course-v1:org+c1+run' }, enrollments: 5 },
      { courseRun: { id: 'course-v1:org+c2+run' }, enrollments: 3 },
    ];
    mockHttpClient.get.mockResolvedValue({ data: { results: mockCourses } });

    const { Wrapper, queryClient } = createWrapper();
    const { result } = renderHook(() => useCatalogCourses(learningPathId), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // Data should be stored under CATALOG_COURSES key
    const cachedByCorrectKey = queryClient.getQueryData(QUERY_KEYS.CATALOG_COURSES(learningPathId));
    expect(cachedByCorrectKey).toEqual(mockCourses);

    // Data must NOT be stored under the old wrong key (COURSE_ENROLLMENT_STATUS)
    const cachedByWrongKey = queryClient.getQueryData(QUERY_KEYS.COURSE_ENROLLMENT_STATUS(learningPathId));
    expect(cachedByWrongKey).toBeUndefined();
  });

  it('fetches catalog courses from the correct API endpoint', async () => {
    const learningPathId = '7';
    mockHttpClient.get.mockResolvedValue({ data: { results: [] } });

    const { Wrapper } = createWrapper();
    renderHook(() => useCatalogCourses(learningPathId), { wrapper: Wrapper });

    await waitFor(() => expect(mockHttpClient.get).toHaveBeenCalledTimes(1));

    const calledUrl = mockHttpClient.get.mock.calls[0][0].toString();
    expect(calledUrl).toContain(`/partner_catalog/api/v1/catalogs/${learningPathId}/courses/`);
  });

  it('is disabled when learningPathId is falsy', () => {
    mockHttpClient.get.mockResolvedValue({ data: { results: [] } });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useCatalogCourses(null), { wrapper: Wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(mockHttpClient.get).not.toHaveBeenCalled();
  });
});

describe('useEnrollCourse', () => {
  it('invalidates both COURSE_ENROLLMENT_STATUS and CATALOG_COURSES after successful enrollment', async () => {
    const learningPathId = '42';
    const courseId = 'course-v1:org+c1+run';

    mockHttpClient.post.mockResolvedValue({ data: {} });

    const { Wrapper, queryClient } = createWrapper();

    // Pre-populate both caches so we can verify invalidation
    queryClient.setQueryData(QUERY_KEYS.COURSE_ENROLLMENT_STATUS(courseId), { isEnrolled: false });
    queryClient.setQueryData(QUERY_KEYS.CATALOG_COURSES(learningPathId), [
      { courseRun: { id: courseId }, enrollments: 0 },
    ]);
    queryClient.setQueryData(QUERY_KEYS.CATALOG_COURSES('other-catalog'), []);

    const { result } = renderHook(() => useEnrollCourse(learningPathId), { wrapper: Wrapper });

    await act(async () => {
      result.current.mutate(courseId);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // Both queries should be invalidated (marked stale) after enrollment
    const enrollmentStatusState = queryClient.getQueryState(
      QUERY_KEYS.COURSE_ENROLLMENT_STATUS(courseId),
    );
    const catalogCoursesState = queryClient.getQueryState(
      QUERY_KEYS.CATALOG_COURSES(learningPathId),
    );

    expect(enrollmentStatusState?.isInvalidated).toBe(true);
    expect(catalogCoursesState?.isInvalidated).toBe(true);
    // Only the targeted keys are invalidated, not the whole cache
    expect(
      queryClient.getQueryState(QUERY_KEYS.CATALOG_COURSES('other-catalog'))?.isInvalidated,
    ).toBe(false);
  });

  it('posts to the correct enrollment endpoint', async () => {
    const learningPathId = '42';
    const courseId = 'course-v1:org+c1+run';
    mockHttpClient.post.mockResolvedValue({ data: {} });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useEnrollCourse(learningPathId), { wrapper: Wrapper });

    await act(async () => {
      result.current.mutate(courseId);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const calledUrl = mockHttpClient.post.mock.calls[0][0].toString();
    expect(calledUrl).toContain(
      `/partner_catalog/api/v1/catalogs/${learningPathId}/courses/${courseId}/enroll/`,
    );
  });
});

describe('useLearningPathDetail', () => {
  const byLinkUrl = 'http://localhost:8000/partner_catalog/api/v1/catalogs/by-link/ACME/acme-onboarding/';

  // Same retry as the app's query client, to show that a 404 is not requested again.
  const renderDetail = (org, slug) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
    // eslint-disable-next-line react/prop-types
    const Wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    return { queryClient, ...renderHook(() => useLearningPathDetail(org, slug), { wrapper: Wrapper }) };
  };

  it('opens the catalog by its link, without the list of catalogs', async () => {
    const catalog = { id: 'catalog-uuid', slug: 'acme-onboarding', can_join: true };
    mockHttpClient.get.mockResolvedValue({ data: catalog });

    const { result, queryClient } = renderDetail('ACME', 'acme-onboarding');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(catalog);
    expect(mockHttpClient.get).toHaveBeenCalledTimes(1);
    expect(mockHttpClient.get).toHaveBeenCalledWith(byLinkUrl);
    expect(queryClient.getQueryData(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding'))).toEqual(catalog);
  });

  it('encodes the organization and the slug of the link', async () => {
    mockHttpClient.get.mockResolvedValue({ data: {} });

    const { result } = renderDetail('A/B', 'x y');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockHttpClient.get).toHaveBeenCalledWith(
      'http://localhost:8000/partner_catalog/api/v1/catalogs/by-link/A%2FB/x%20y/',
    );
  });

  it('does not retry a 404', async () => {
    mockHttpClient.get.mockRejectedValue(Object.assign(new Error('Not found'), { response: { status: 404 } }));

    const { result } = renderDetail('ACME', 'acme-onboarding');

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error.response.status).toBe(404);
    expect(mockHttpClient.get).toHaveBeenCalledTimes(1);
  });

  it('retries other errors as the other queries do', async () => {
    mockHttpClient.get.mockRejectedValue(Object.assign(new Error('Server error'), { response: { status: 500 } }));

    const { result } = renderDetail('ACME', 'acme-onboarding');

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mockHttpClient.get).toHaveBeenCalledTimes(2);
  });

  it('is disabled without an organization or a slug', () => {
    const { result } = renderDetail('ACME', undefined);

    expect(result.current.fetchStatus).toBe('idle');
    expect(mockHttpClient.get).not.toHaveBeenCalled();
  });
});

describe('usePrefetchLearningPathDetail', () => {
  it('prefetches the catalog under the key of its link', async () => {
    const catalog = { id: 'catalog-uuid', steps: [] };
    mockHttpClient.get.mockResolvedValue({ data: catalog });

    const { Wrapper, queryClient } = createWrapper();
    const { result } = renderHook(() => usePrefetchLearningPathDetail(), { wrapper: Wrapper });

    result.current('ACME', 'acme-onboarding');

    await waitFor(() => expect(
      queryClient.getQueryData(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding')),
    ).toEqual(catalog));
    expect(mockHttpClient.get).toHaveBeenCalledWith(
      'http://localhost:8000/partner_catalog/api/v1/catalogs/by-link/ACME/acme-onboarding/',
    );
  });
});

describe('useEnrollLearningPath', () => {
  const learningPathId = 'catalog-uuid';

  const renderEnroll = () => {
    const { Wrapper, queryClient } = createWrapper();
    queryClient.setQueryData(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding'), { id: learningPathId });
    queryClient.setQueryData(QUERY_KEYS.ALL_LEARNING_PATHS, []);
    queryClient.setQueryData(QUERY_KEYS.CATALOG_COURSES(learningPathId), []);
    const { result } = renderHook(() => useEnrollLearningPath(), { wrapper: Wrapper });
    const isInvalidated = (queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated;
    return { result, isInvalidated };
  };

  it('refreshes the catalog page and the list after joining', async () => {
    mockHttpClient.post.mockResolvedValue({ data: {} });
    const { result, isInvalidated } = renderEnroll();

    await act(async () => { result.current.mutate(learningPathId); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockHttpClient.post).toHaveBeenCalledWith(
      `http://localhost:8000/partner_catalog/api/v1/catalogs/${learningPathId}/enroll/`,
    );
    expect(isInvalidated(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding'))).toBe(true);
    // A Link only catalog joined from its link was not in the list.
    expect(isInvalidated(QUERY_KEYS.ALL_LEARNING_PATHS)).toBe(true);
    expect(isInvalidated(QUERY_KEYS.CATALOG_COURSES(learningPathId))).toBe(false);
  });

  it('refreshes the catalog page when joining is refused, so it shows why', async () => {
    mockHttpClient.post.mockRejectedValue(Object.assign(new Error('Forbidden'), {
      response: { status: 403, data: { code: 'invitation_required' } },
    }));
    const { result, isInvalidated } = renderEnroll();

    await act(async () => { result.current.mutate(learningPathId); });
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(isInvalidated(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding'))).toBe(true);
  });
});

describe('useDeclineInvitation', () => {
  it('refreshes the list and the catalog pages after declining', async () => {
    mockHttpClient.post.mockResolvedValue({ data: {} });
    const { Wrapper, queryClient } = createWrapper();
    queryClient.setQueryData(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding'), { id: 'catalog-uuid' });
    queryClient.setQueryData(QUERY_KEYS.ALL_LEARNING_PATHS, []);
    const { result } = renderHook(() => useDeclineInvitation(), { wrapper: Wrapper });

    await act(async () => { result.current.mutate('catalog-uuid'); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockHttpClient.post).toHaveBeenCalledWith(
      'http://localhost:8000/partner_catalog/api/v1/catalogs/catalog-uuid/decline/',
    );
    expect(queryClient.getQueryState(QUERY_KEYS.ALL_LEARNING_PATHS).isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(QUERY_KEYS.LEARNING_PATH_DETAIL('ACME', 'acme-onboarding')).isInvalidated,
    ).toBe(true);
  });
});
