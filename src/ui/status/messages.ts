export default {
  'ui.status': 'How things stand',
  'ui.status.fine': 'All is well. There is nothing to do.',
  'ui.status.settled': 'This is settled.',
  'ui.status.understood': 'Understood',
  'ui.status.unsent.one': '{count} change is safe on this phone and waits to be sent.',
  'ui.status.unsent.other': '{count} changes are safe on this phone and wait to be sent.',
  'ui.status.storageFull': 'This phone is full',
  'ui.status.storageFullText':
    'New entries and ticks may not be saved now. What was saved before is still there.',
  'ui.status.storageFullHelp':
    'Make room on the phone, for example by deleting videos or apps you no longer need. Then enter it again.',
  'ui.status.upgrade': 'Please update the app',
  'ui.status.upgradeText':
    'This version is too old to exchange changes with the other phone. Updating takes a moment, and nothing is lost.',
  'ui.status.upgradeSignedOut':
    'A newer version of the app has already been used on this phone. Update now to go on; nothing you entered is lost.',
  'ui.status.updateNow': 'Update now',
  'ui.status.updating': 'Updating …',
  'ui.status.reset': 'All data of the household was deleted',
  'ui.status.resetText':
    'It cannot be brought back. This phone still has its copy, but no longer exchanges anything. Save what you want to keep, then erase this phone.',
  'ui.status.erase': 'Erase this phone',
  'ui.status.eraseSure': 'Really erase? What you have not saved as a copy is then gone.',
  'ui.status.eraseNo': 'Not yet',
  'ui.status.eraseYes': 'Erase now',
  'ui.status.signIn': 'Please sign in again',
  'ui.status.signInText': 'Until then, this phone exchanges nothing with the other one. Nothing is lost.',
  'ui.status.noHouseholdText':
    'Nothing on this phone is lost. If this message stays after signing in, whoever runs the server must check your account.',
  'ui.status.wipeUnknown': 'Keep the data deleted?',
  'ui.status.wipeText':
    'The server was set up from a copy made before you deleted all data. Keep it deleted, or bring the old data back?',
  'ui.status.wipeUntil': 'Until you decide, nothing is sent. You can go on using the app.',
  'ui.status.keepDeleted': 'Keep it deleted',
  'ui.status.bringBack': 'Bring it back',
  'ui.status.wipeDeleted': 'Decided: the old data stays deleted.',
  'ui.status.wipeOld': 'Decided: the old data comes back.',
  'ui.status.wrongPerson': 'The server takes you for someone else',
  'ui.status.wrongPersonText':
    'On this phone you are {name}, but not on the server. Only whoever runs the server can correct who you are.',
  'ui.status.wrongPersonOwn':
    'Until then, your weight data stays on this phone only. Better save a copy of it.',
  'ui.status.full': 'The server is full',
  'ui.status.fullText':
    'It takes no new changes now. Yours stay on this phone. Tell whoever runs the server; they can make room.',
  'ui.status.overruled': 'A change was not used',
  'ui.status.overruledDish':
    'The other phone had already marked “{dish}” as cooked. Your change was not used.',
  'ui.status.overruledText': 'The other phone had already marked this as cooked. Your change was not used.',
  'ui.status.twoPlans': 'Two plans for one week',
  'ui.status.twoPlansFrom': 'Two plans for the week from {day}',
  'ui.status.twoPlansText': 'Both phones planned this week. Which plan do you want to keep?',
  'ui.status.use': 'Use this one',
  'ui.status.plan': 'Plan {number}',
  'ui.status.inUse': 'in use now',
  'ui.status.dinners': 'Dinners: {dishes}',
  'ui.status.shopping': 'Shopping on {day}',
  'ui.status.cooked.one': '{count} dish cooked',
  'ui.status.cooked.other': '{count} dishes cooked',
  'ui.status.chosen': 'Plan {number} is used.',
  'ui.status.rejected.one': 'The server did not take {count} change',
  'ui.status.rejected.other': 'The server did not take {count} changes',
  'ui.status.rejectedText':
    'Everything is still on this phone, but the other phone does not see it. It is sent again when you change it or after an update of the app.',
  'ui.status.listOutOfDate': 'The shopping list is not up to date',
  'ui.status.listOutOfDateText': 'The next change to the week or the list updates it.',
  'ui.status.restoredText':
    'The server was set up again from a copy. This phone sends everything once more. There is nothing to do.',
  'ui.status.unknownDish': 'Unknown dish',
  'ui.status.unknown.one': 'This phone does not know {count} dish',
  'ui.status.unknown.other': 'This phone does not know {count} dishes',
  'ui.status.unknownAllergens': 'Allergens unknown: check before eating.',
  'ui.status.unknownFood': 'Its food may be missing from the shopping list.',
  'ui.status.unknownHelp':
    'The other phone may show the dish. Updating the app on this phone usually helps, or choose another dish.',
  'ui.status.notice': 'From the server at home',
  'ui.status.notice.backupCloudOld': 'The last safe backup is from {date}.',
  'ui.status.notice.backupStickOld': 'The USB stick has had no backup since {date}.',
  'ui.status.notice.restoreTestOld':
    'It has not been tested since {date} whether the backup can be brought back.',
  'ui.status.notice.dataShrunk':
    'Much less is stored since {date}. If not on purpose, it can be brought back for about three months.',
  'ui.status.notice.spaceLow':
    'The server has been running out of space since {date}. Soon it can take no new entries.',
  'ui.status.notice.updateOld': 'The app on the server has not been updated since {date}.',
  'ui.status.notice.certificateOld': 'The app’s secure address expires soon. Known since {date}.',
  'ui.status.notice.statusOld': 'The server has not checked itself since {date}. Backups may not be running.',
  'ui.status.notice.other': 'The server has reported a problem since {date}.',
  'ui.status.do': 'Tell whoever runs the server.',
  'ui.status.do.backupStickOld': 'Please plug the stick in.',
  'ui.status.do.dataShrunk': 'Did you delete something on purpose? If not, tell whoever runs the server.',
  'ui.status.updateNone':
    'There is no newer version yet. Nothing is lost. Tell whoever runs the server, and try again later.',
  'ui.status.updateUnreachable':
    'The newer version could not be loaded now. Nothing is lost. Try again when the home server can be reached.',
  'ui.status.broken': 'Something in the week does not fit',
  'ui.status.toWeek': 'Go to the week',
} as const;
