import { getAuthenticatedHttpClient, getAuthenticatedUser } from '@edx/frontend-platform/auth';
import { getConfig, camelCaseObject } from '@edx/frontend-platform';

export async function fetchLearningPaths() {
  const client = getAuthenticatedHttpClient();
  // FIXME: This API has pagination.
  const response = await client.get(`${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/`);
  const data = response.data.results || response.data;

  return camelCaseObject(data);
}

export async function fetchLearningPathDetail(key) {
  const client = getAuthenticatedHttpClient();
  const response = await client.get(`${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${key}/`);
  return camelCaseObject(response.data);
}

export async function fetchCatalogCourses(catalogId) {
  const client = getAuthenticatedHttpClient();
  const response = await client.get(`${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${catalogId}/courses/?page_size=10000`);
  return camelCaseObject(response.data.results);
}

export async function fetchLearnerDashboard() {
  const response = await getAuthenticatedHttpClient().get(`${getConfig().LMS_BASE_URL}/api/learner_home/init/`);
  const courses = response.data.courses || [];
  const emailConfirmation = response.data.emailConfirmation || {};
  const enterpriseDashboard = response.data.enterpriseDashboard || {};

  const processedCourses = camelCaseObject(courses.map(course => {
    const { courseRun, course: courseInfo, enrollment } = course;

    return {
      id: courseRun.courseId,
      number: courseRun.courseId.split(':')[1].split('+')[1],
      org: courseRun.courseId.split(':')[1].split('+')[0],
      run: courseRun.courseId.split(':')[1].split('+')[2],
      name: courseInfo.courseName,
      shortDescription: null,
      endDate: courseRun.endDate,
      startDate: courseRun.startDate,
      courseImageAssetPath: courseInfo.bannerImgSrc,
      isStarted: courseRun.isStarted,
      isArchived: courseRun.isArchived,
      enrollmentDate: enrollment?.lastEnrolled || null,
    };
  }));

  return {
    courses: processedCourses,
    emailConfirmation: camelCaseObject(emailConfirmation),
    enterpriseDashboard: camelCaseObject(enterpriseDashboard),
  };
}

export async function fetchCourseDetails(courseId) {
  const response = await getAuthenticatedHttpClient().get(
    `${getConfig().LMS_BASE_URL}/api/courses/v1/courses/${encodeURIComponent(courseId)}/`,
  );
  const { data } = response;

  return camelCaseObject({
    id: data.course_id,
    number: data.number,
    org: data.org,
    run: data.id.split(':')[1].split('+')[2],
    name: data.name,
    shortDescription: data.short_description,
    endDate: data.end,
    startDate: data.start,
    courseImageAssetPath: data.media.course_image.uri,
    description: data.overview,
    selfPaced: data.pacing === 'self',
    duration: data.effort,
  });
}

export async function reportCourseLoadFailures(learningPathId, failures) {
  const client = getAuthenticatedHttpClient();
  return client.post(
    `${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${learningPathId}/course-load-failures/`,
    { failures: failures.map(({ courseKey, status }) => ({ course_key: courseKey, status })) },
  );
}

export async function fetchCourseCompletion(courseId) {
  try {
    const { username } = getAuthenticatedUser();
    const client = getAuthenticatedHttpClient();
    const response = await client.get(
      `${getConfig().LMS_BASE_URL}/completion-aggregator/v1/course/${encodeURIComponent(courseId)}/?username=${username}`,
    );
    return response.data.results?.[0]?.completion?.percent ?? 0.0;
  } catch (error) {
    // Handle API errors - they indicate the user is not enrolled or did not complete any XBlocks.
    return 0.0;
  }
}

export async function fetchAllCourseCompletions() {
  const { username } = getAuthenticatedUser();
  const client = getAuthenticatedHttpClient();

  let allResults = [];
  let nextUrl = `${getConfig().LMS_BASE_URL}/completion-aggregator/v1/course/?username=${username}&page_size=10000`;

  while (nextUrl) {
    // eslint-disable-next-line no-await-in-loop
    const response = await client.get(nextUrl);
    const results = response.data.results || [];

    allResults = [...allResults, ...results];

    nextUrl = response.data.pagination?.next ? response.data.pagination.next : null;
  }

  return camelCaseObject(allResults.map(item => ({
    course_key: item.course_key,
    completion: item.completion,
  })));
}

export async function enrollInLearningPath(learningPathId) {
  const client = getAuthenticatedHttpClient();
  return client.post(
    `${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${learningPathId}/enroll/`,
  );
}

export async function declineInvitation(learningPathId) {
  const client = getAuthenticatedHttpClient();
  return client.post(
    `${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${learningPathId}/decline/`,
  );
}

export async function enrollInCourse(learningPathId, courseId) {
  const client = getAuthenticatedHttpClient();
  return client.post(
    `${getConfig().LMS_BASE_URL}/partner_catalog/api/v1/catalogs/${learningPathId}/courses/${courseId}/enroll/`,
  );
}

export async function fetchCourseEnrollmentStatus(courseId) {
  const client = getAuthenticatedHttpClient();
  try {
    const response = await client.get(
      `${getConfig().LMS_BASE_URL}/api/enrollment/v1/enrollment/${courseId}`,
    );
    return {
      isEnrolled: response.data?.is_active === true,
      data: camelCaseObject(response.data),
    };
  } catch (error) {
    // Handle API errors - they indicate the user is not enrolled.
    return {
      isEnrolled: false,
      error,
    };
  }
}

export async function fetchOrganizations() {
  const client = getAuthenticatedHttpClient();

  let allResults = [];
  let nextUrl = `${getConfig().LMS_BASE_URL}/api/organizations/v0/organizations/?page_size=100`;

  while (nextUrl) {
    // eslint-disable-next-line no-await-in-loop
    const response = await client.get(nextUrl);
    const results = response.data.results || [];
    allResults = [...allResults, ...results];
    nextUrl = response.data.next || null;
  }

  return camelCaseObject(allResults.map(org => ({
    shortName: org.short_name,
    name: org.name,
    logo: org.logo,
  })));
}

/**
 * Lists the learner's certificates in a single request. The LMS only returns passing
 * certificates that are already viewable in their course, so a certificate whose
 * available date has not been reached is not listed.
 */
export async function fetchCertificates() {
  const client = getAuthenticatedHttpClient();
  const { username } = getAuthenticatedUser();
  const response = await client.get(
    `${getConfig().LMS_BASE_URL}/api/certificates/v0/certificates/${username}/`,
  );
  return camelCaseObject(response.data);
}
