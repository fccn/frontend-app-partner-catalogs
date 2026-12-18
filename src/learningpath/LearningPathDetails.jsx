import React, { useMemo, useState, useEffect } from 'react';
import {
  useParams, Link, useSearchParams, useNavigate,
} from 'react-router-dom';
import {
  Row, Spinner, Icon, Button, Chip, Card, Collapsible, Col,
  Stack,
  AlertModal,
  ActionRow,
} from '@openedx/paragon';
import {
  Person,
  Award,
  Calendar,
  ChevronLeft,
  BookOpen,
  Check,
  AccessTimeFilled,
} from '@openedx/paragon/icons';
import { useIntl, FormattedDate } from '@edx/frontend-platform/i18n';
import {
  useLearningPathDetail, useCoursesByIds, useEnrollLearningPath, useOrganizations,
  useDeclineInvitation,
} from './data/queries';
import DataSharingAuthorizationModal from './DataSharingAuthorizationModal';
import { CoursesWithProgressList } from './progress';
import { useScreenSize } from '../hooks/useScreenSize';
import messages from './message';
import { useToast } from '../hooks/useToast';
import { getJoinBlockerMessage, JOIN_BLOCKER } from './joinBlocker';

/**
 * Error codes returned in `code` by the catalog enrollment endpoint
 * (POST /partner_catalog/api/v1/catalogs/{id}/enroll/),
 * mirroring `default_code` in openedx-corporate `partner_catalog/exceptions.py`.
 */
export const CATALOG_ENROLLMENT_API_ERROR = Object.freeze({
  USER_LIMIT_REACHED: 'user_limit_reached',
  CATALOG_UNAVAILABLE: 'catalog_unavailable',
  INVITATION_REQUIRED: 'invitation_required',
  EMAIL_DOMAIN_NOT_ALLOWED: 'email_domain_not_allowed',
  ACCOUNT_NOT_ACTIVATED: 'account_not_activated',
});

const LearningPathDetailPage = () => {
  const intl = useIntl();
  const { formatMessage } = intl;
  const { isMedium, isLarge } = useScreenSize();
  const { org, key: catalogId } = useParams();
  const navigate = useNavigate();
  const [queryParams, setQueryParams] = useSearchParams();
  const [enrolling, setEnrolling] = useState(false);
  const [openCollapsible, setOpenCollapsible] = useState(null);
  const [localStatus, setLocalStatus] = useState(null);
  const [activeTab, setActiveTab] = useState(null);

  const handleCollapsibleToggle = (collapsibleId) => {
    setOpenCollapsible(openCollapsible === collapsibleId ? null : collapsibleId);
  };

  // Scroll to the top when the component mounts.
  useEffect(() => {
    // Add a timeout to ensure DOM updates are complete.
    const id = setTimeout(() => window.scrollTo({ top: 0, behavior: 'instant' }), 10);
    return () => clearTimeout(id);
  }, []);

  // Opened by its link, not looked up in the user's list: a Link only catalog is not listed for
  // users who are not its learners or invited, but it opens from its link.
  const {
    data: detail,
    isLoading: loadingDetail,
    error: detailError,
  } = useLearningPathDetail(org, catalogId);

  const key = detail?.id;

  useEffect(() => {
    if (detail && activeTab === null) {
      setActiveTab(detail.enrollmentDate ? 'courses' : 'about');
    }
  }, [detail, activeTab]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isOpenConfirmationModal, setIsOpenConfirmationModal] = useState(false);

  const enrollMutation = useEnrollLearningPath();
  const { showToast } = useToast();
  const declineInvitationMutation = useDeclineInvitation();

  const handleCloseConfirmationModal = () => setIsOpenConfirmationModal(false);
  const handleCloseGDPRModal = () => setIsModalOpen(false);

  const handleDeclineInvitation = () => {
    declineInvitationMutation.mutate(key, {
      onSuccess: () => {
        handleCloseGDPRModal();
        navigate('/');
      },
      onError: () => {
        showToast(formatMessage(messages.genericErrorAction));
      },

    });
  };

  const handleDoNotShare = (decline = false) => {
    if (decline) {
      setIsOpenConfirmationModal(true);
    } else {
      handleCloseGDPRModal();
    }
  };

  const handleAllowAndContinue = () => {
    if (detail && !detail.enrollmentDate) {
      setEnrolling(true);
      handleCloseGDPRModal();
      enrollMutation.mutate(key, {
        onSuccess: () => {
          setLocalStatus('accepted');
          setEnrolling(false);
          setActiveTab('courses');
        },
        onError: ({ response }) => {
          switch (response?.data?.code) {
            case CATALOG_ENROLLMENT_API_ERROR.USER_LIMIT_REACHED:
              showToast(formatMessage(messages.userLimitReached));
              break;
            case CATALOG_ENROLLMENT_API_ERROR.CATALOG_UNAVAILABLE:
              showToast(formatMessage(messages.catalogUnavailable));
              break;
            case CATALOG_ENROLLMENT_API_ERROR.INVITATION_REQUIRED:
              showToast(formatMessage(messages.joinInvitationRequired));
              break;
            case CATALOG_ENROLLMENT_API_ERROR.EMAIL_DOMAIN_NOT_ALLOWED:
              showToast(formatMessage(messages.joinEmailDomainNotAllowed));
              break;
            case CATALOG_ENROLLMENT_API_ERROR.ACCOUNT_NOT_ACTIVATED:
              showToast(formatMessage(messages.joinAccountNotActivated));
              break;
            default:
              showToast(formatMessage(messages.genericErrorAction));
          }
          setEnrolling(false);
        },
      });
    }
  };

  const courseIds = useMemo(() => (detail && detail.steps ? detail.steps.map(step => step.courseKey) : []), [detail]);

  const {
    data: coursesForPath,
    isLoading: loadingCourses,
    error: coursesError,
  } = useCoursesByIds(courseIds);

  const accessUntilDate = useMemo(() => {
    if (!coursesForPath) {
      return null;
    }

    let maxDate = null;
    for (const c of coursesForPath) {
      if (c.endDate) {
        const endDateObj = new Date(c.endDate);
        if (!maxDate || endDateObj > maxDate) {
          maxDate = endDateObj;
        }
      }
    }
    return maxDate;
  }, [coursesForPath]);

  const handleEnrollClick = async () => {
    setIsModalOpen(true);
  };
  const status = (localStatus || detail?.status || 'self enrollment').toLowerCase();
  const isEnrolledInLearningPath = status === 'accepted' || detail?.joinBlocker === JOIN_BLOCKER.ALREADY_JOINED;
  // `status` only tells whether there is an invitation: whether the catalog can be joined comes from the server.
  const canJoin = !isEnrolledInLearningPath && detail?.canJoin === true;
  const isDetailLoaded = !!detail;
  const openParam = queryParams.get('open');

  useEffect(() => {
    if (!isDetailLoaded) {
      // Wait for the catalog: whether it can be joined comes with it.
      return;
    }
    const shouldOpenModal = openParam === 'true' && canJoin;

    if (shouldOpenModal) {
      setIsModalOpen(true);
      return;
    }

    handleCloseGDPRModal();

    const params = new URLSearchParams(queryParams);
    params.delete('open');
    setQueryParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openParam, isEnrolledInLearningPath, canJoin, isDetailLoaded]);

  // TODO: Retrieve this from the backend.
  const { data: organizations = {} } = useOrganizations();

  const orgData = useMemo(
    () => ({
      name: organizations[org]?.name || org,
      logo: organizations[org]?.logo,
    }),
    [organizations, org],
  );

  let statusVariant = 'pending';
  let statusAltText = canJoin ? formatMessage(messages.selfEnrollment) : null;

  switch (status) {
    case 'sent':
      statusVariant = 'pending';
      statusAltText = formatMessage(messages.pendingInvitation);
      break;
    case 'accepted':
      statusVariant = 'accepted';
      statusAltText = formatMessage(messages.activeStatus);
      break;
    default:
      break;
  }

  let content;
  if (loadingDetail || loadingCourses) {
    content = (
      <div className="d-flex justify-content-center align-items-center vh-100">
        <Spinner animation="border" variant="primary" />
      </div>
    );
  } else if (detailError || !detail) {
    // The same 404 for a missing catalog and for an Invitation only one the user cannot open.
    const isNotFound = detailError?.response?.status === 404;
    content = (
      <div className="p-4">
        <Link to="/" className="d-flex align-items-center text-decoration-none mb-4">
          <Icon src={ChevronLeft} className="mr-2" />
          <span>{formatMessage(messages.backToMyCatalogs)}</span>
        </Link>
        <p className="text-center">
          {formatMessage(isNotFound ? messages.catalogNotFound : messages.failedToLoadDetail)}
        </p>
      </div>
    );
  } else {
    const {
      name,
      image,
      availableEndDate,
      userLimit,
    } = detail;

    const joinBlockerMessage = isEnrolledInLearningPath ? null : getJoinBlockerMessage(intl, detail);

    const detailSection = (
      <div className="hero px-4 px-md-6 py-4 bg-light-200">
        <div className="mb-4">
          <Link
            to="/"
            className="d-flex align-items-center text-decoration-none"
          >
            <Icon src={ChevronLeft} className="mr-2" />
            <span>
              {formatMessage(messages.backToMyCatalogs)}
            </span>
          </Link>
        </div>

        <Card
          orientation={isMedium ? 'vertical' : 'horizontal'}
          className="w-100"
        >
          <Card.ImageCap
            src={image}
            srcAlt={`${name} catalog image`}
            logoSrc={orgData?.logo}
            logoAlt={`${orgData?.name} logo`}
          />

          <Card.Body className="px-4 px-md-5 py-2 bg-light-200">
            <Stack direction={isLarge ? 'vertical' : 'horizontal'} gap={4} className="justify-content-between">

              <Card.Section className="pt-1 pb-2">
                <h1 className="mb-2">
                  {name}
                </h1>
                <p className="text-muted mb-3">
                  {detail?.partner?.name || orgData?.name || ''}
                </p>
                <div className="d-flex align-items-center flex-wrap">
                  {statusAltText && (
                  <Chip
                    className={`status-chip status-${statusVariant} mr-2 mb-2 px-4`}
                  >
                    {statusAltText}
                  </Chip>
                  )}

                  {detail?.courses != null && (
                  <Chip
                    iconBefore={BookOpen}
                    variant="light"
                    className="courses-counter border-0 mb-2 bg-gray-100"
                  >
                    {formatMessage(messages.coursesCount, { count: detail.courses })}
                  </Chip>
                  )}
                </div>
              </Card.Section>

              {canJoin && (
              <div className="mt-3 mt-lg-0 d-flex w-100 w-lg-auto justify-content-stretch justify-content-lg-end">
                <Button
                  size="md"
                  className="w-100 w-lg-auto text-nowrap d-flex align-items-center justify-content-center"
                  onClick={handleEnrollClick}
                  disabled={enrolling}
                >
                  {(() => {
                    if (enrolling) { return formatMessage(messages.enrolling); }
                    if (status === 'sent') { return formatMessage(messages.acceptInvitationText); }
                    return formatMessage(messages.selfEnrollment);
                  })()}
                  <Icon src={Check} className="ml-2" />
                </Button>
              </div>
              )}
              {joinBlockerMessage && (
                <p className="join-blocker mt-3 mt-lg-0 mb-0 align-self-lg-center">{joinBlockerMessage}</p>
              )}
            </Stack>

          </Card.Body>
        </Card>
      </div>
    );

    content = (
      <div className="detail-page learning-path-detail-page">
        {detailSection}

        <Row className="py-5 mx-0 hero-info lp-hero-info gy-3 border-bottom border-gray-100 bg-white">
          {accessUntilDate && (
          <Col xs={12} sm={6} md="auto" className="d-flex">
            <Icon src={AccessTimeFilled} className="mr-3 mt-1" />
            <div>
              <p className="mb-0 font-weight-bold">
                <FormattedDate value={accessUntilDate} dateStyle="medium" />
              </p>
              <p className="mb-0">{formatMessage(messages.accessEnds)}</p>
            </div>
          </Col>
          )}

          <Col xs={12} sm={6} md="auto" className="d-flex align-items-center">
            <Icon src={Award} size="lg" className="mr-3 mt-1" />
            <div>
              <p className="mb-0 font-weight-bold">{formatMessage(messages.certificate)}</p>
              <p className="mb-0">
                {formatMessage(messages.coursesIncludeCertification)}
              </p>
            </div>
          </Col>

          <Col xs={12} sm={6} md="auto" className="d-flex align-items-center">
            <Icon src={Calendar} size="lg" className="mr-3 mt-1" />
            <div>
              <p className="mb-0 font-weight-bold">
                {availableEndDate
                  ? <FormattedDate value={availableEndDate} dateStyle="medium" />
                  : formatMessage(messages.noEndDate)}
              </p>
              <p className="mb-0">
                {formatMessage(messages.enrollmentEndDate)}
              </p>
            </div>
          </Col>

          <Col xs={12} sm={6} md="auto" className="d-flex align-items-center">
            <Icon src={Person} size="lg" className="mr-3 mt-1" />
            <div>
              <p className="mb-0 font-weight-bold">{formatMessage(messages.users, { count: userLimit })}</p>
              <p className="mb-0">
                {formatMessage(messages.maxEnrolledUsers)}
              </p>
            </div>
          </Col>
        </Row>

        <div className="py-3 lp-info">
          {isMedium ? (
            <div className="mobile-content px-3">
              <Collapsible
                title={formatMessage(messages.coursesTitle)}
                open={openCollapsible === 'courses'}
                onToggle={() => handleCollapsibleToggle('courses')}
                className="mb-2"
              >
                <section id="courses">
                  {!loadingCourses && !coursesError && (!coursesForPath || coursesForPath.length === 0) && (
                    <p>{formatMessage(messages.noSubCourses)}</p>
                  )}
                  {!loadingCourses && !coursesError && coursesForPath && coursesForPath.length > 0 && (
                    <CoursesWithProgressList
                      courses={coursesForPath}
                      learningPathSteps={detail?.steps}
                      learningPathId={key}
                      isEnrolledInLearningPath={isEnrolledInLearningPath}
                    />
                  )}
                </section>
              </Collapsible>
            </div>
          ) : (
            <div className="desktop-content">
              <div id="courses-section-wrapper">
                <section id="courses">
                  {!loadingCourses && !coursesError && (!coursesForPath || coursesForPath.length === 0) && (
                    <p>{formatMessage(messages.noSubCourses)}</p>
                  )}
                  {!loadingCourses && !coursesError && coursesForPath && coursesForPath.length > 0 && (
                    <CoursesWithProgressList
                      courses={coursesForPath}
                      learningPathSteps={detail?.steps}
                      learningPathId={key}
                      isEnrolledInLearningPath={isEnrolledInLearningPath}
                    />
                  )}
                </section>
              </div>
            </div>
          )}

          <DataSharingAuthorizationModal
            isOpen={isModalOpen}
            onClose={handleDoNotShare}
            onAllow={handleAllowAndContinue}
            partnerName={detail.partner.name}
            additionalMessage={detail.authorizationMessage}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      <AlertModal
        title={formatMessage(messages.headsUp)}
        isOpen={isOpenConfirmationModal}
        onClose={handleCloseConfirmationModal}
        footerNode={(
          <ActionRow>
            <Button variant="tertiary" onClick={handleCloseConfirmationModal}>
              {formatMessage(messages.cancel)}
            </Button>
            <Button variant="danger" onClick={handleDeclineInvitation}>{formatMessage(messages.confirm)}</Button>
          </ActionRow>
        )}
      >
        <p>
          {formatMessage(messages.declineConfirmationMessage)}
        </p>
      </AlertModal>

      {content}
    </>
  );
};

export default LearningPathDetailPage;
