import messages from './message';

/**
 * Values of `join_blocker` in the learner catalog (openedx-corporate `partner_catalog`): why the user
 * cannot join the catalog right now. It is `null` exactly when `can_join` is true.
 *
 * Whether to offer joining comes from `canJoin` only: a `null` status no longer means "self enrollment",
 * since a Public or Link only catalog without self-enrollment can be opened by anyone but joined only
 * with an invitation.
 */
export const JOIN_BLOCKER = Object.freeze({
  ALREADY_JOINED: 'already_joined',
  NOT_STARTED: 'not_started',
  ENDED: 'ended',
  INVITATION_REQUIRED: 'invitation_required',
  EMAIL_DOMAIN_NOT_ALLOWED: 'email_domain_not_allowed',
  ACCOUNT_NOT_ACTIVATED: 'account_not_activated',
  USER_LIMIT_REACHED: 'user_limit_reached',
});

const DATE_FORMAT = { month: 'short', day: 'numeric', year: 'numeric' };

/**
 * The text that tells the user why they cannot join a catalog, or `null` when there is nothing to say
 * (they can join it, or they already did).
 *
 * @param {object} intl - `useIntl()`.
 * @param {object} catalog - The camelCased learner catalog.
 * @returns {string|null}
 */
export const getJoinBlockerMessage = (
  { formatMessage, formatDate },
  {
    canJoin, joinBlocker, availableStartDate, availableEndDate,
  },
) => {
  if (canJoin || joinBlocker === JOIN_BLOCKER.ALREADY_JOINED) {
    return null;
  }
  switch (joinBlocker) {
    case JOIN_BLOCKER.INVITATION_REQUIRED:
      return formatMessage(messages.joinInvitationRequired);
    case JOIN_BLOCKER.EMAIL_DOMAIN_NOT_ALLOWED:
      return formatMessage(messages.joinEmailDomainNotAllowed);
    case JOIN_BLOCKER.ACCOUNT_NOT_ACTIVATED:
      return formatMessage(messages.joinAccountNotActivated);
    case JOIN_BLOCKER.USER_LIMIT_REACHED:
      return formatMessage(messages.userLimitReached);
    case JOIN_BLOCKER.NOT_STARTED:
      if (availableStartDate) {
        return formatMessage(messages.joinNotStarted, { date: formatDate(availableStartDate, DATE_FORMAT) });
      }
      break;
    case JOIN_BLOCKER.ENDED:
      if (availableEndDate) {
        return formatMessage(messages.joinEnded, { date: formatDate(availableEndDate, DATE_FORMAT) });
      }
      break;
    default:
      break;
  }
  // A reason this app does not know yet, or one without its date.
  return formatMessage(messages.joinUnavailable);
};
