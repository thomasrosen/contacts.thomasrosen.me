#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>
#define NAPI_VERSION 8
#include <node_api.h>

/*
 * Sparkle (https://sparkle-project.org) for the app itself: the window that says there is a new one, loads
 * it, checks who signed it, replaces the app and opens it again. All of that is Sparkle's own; this only
 * lets src/desktop/sparkle.ts start it and open its window. Built and put into the app by build.mjs.
 *
 * `start(feed)`: looks by itself once a day from now on; `feed` is only for trying it out, else SUFeedURL
 * of the Info.plist. `check()`: looks now and shows the window, whatever comes out.
 */

@interface Contacts : NSObject <SPUUpdaterDelegate, SPUStandardUserDriverDelegate>
@property(nonatomic, copy, nullable) NSString *feed;
@end

static Contacts *ours;
static SPUStandardUpdaterController *sparkle;

@implementation Contacts
- (nullable NSString *)feedURLStringForUpdater:(SPUUpdater *)updater {
  return self.feed;
}
- (BOOL)supportsGentleScheduledUpdateReminders {
  return YES;
}
// Without a window of the app (only its symbol is in the menu bar) nothing pops up by itself: it waits until the
// app is opened. Until then its menu says that there is one. Otherwise Sparkle knows best when
- (BOOL)standardUserDriverShouldHandleShowingScheduledUpdate:(SUAppcastItem *)update andInImmediateFocus:(BOOL)immediateFocus {
  return NSApp.activationPolicy == NSApplicationActivationPolicyRegular;
}
- (void)standardUserDriverWillHandleShowingUpdate:(BOOL)handled forUpdate:(SUAppcastItem *)update state:(SPUUserUpdateState *)state {
  if (handled) return;
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(opened) name:NSApplicationDidBecomeActiveNotification object:NSApp];
  if (NSApp.active) [self opened];
}
- (void)opened {
  if (NSApp.activationPolicy != NSApplicationActivationPolicyRegular) return;
  [self forget];
  [sparkle checkForUpdates:nil];
}
- (void)forget {
  [NSNotificationCenter.defaultCenter removeObserver:self name:NSApplicationDidBecomeActiveNotification object:NSApp];
}
- (void)standardUserDriverDidReceiveUserAttentionForUpdate:(SUAppcastItem *)update {
  [self forget];
}
- (void)standardUserDriverWillFinishUpdateSession {
  [self forget];
}
- (void)updater:(SPUUpdater *)updater didAbortWithError:(NSError *)error {
  // 1001: there is none
  if (error.code != SUNoUpdateError) NSLog(@"Sparkle: %@", error);
}
@end

static napi_value Start(napi_env env, napi_callback_info info) {
  if (sparkle) return NULL;
  size_t count = 1;
  napi_value given;
  char feed[1024] = "";
  napi_get_cb_info(env, info, &count, &given, NULL, NULL);
  if (count) napi_get_value_string_utf8(env, given, feed, sizeof feed, NULL);
  @autoreleasepool {
    ours = [Contacts new];
    if (feed[0]) ours.feed = @(feed);
    sparkle = [[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO updaterDelegate:ours userDriverDelegate:ours];
    NSError *error = nil;
    if (![sparkle.updater startUpdater:&error]) {
      sparkle = nil;
      napi_throw_error(env, NULL, error.localizedDescription.UTF8String ?: "Sparkle did not start");
    }
  }
  return NULL;
}

static napi_value Check(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    [sparkle checkForUpdates:nil];
  }
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_property_descriptor all[] = {
    {"start", NULL, Start, NULL, NULL, NULL, napi_default, NULL},
    {"check", NULL, Check, NULL, NULL, NULL, napi_default, NULL},
  };
  napi_define_properties(env, exports, sizeof all / sizeof *all, all);
  return exports;
}
