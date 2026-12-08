#import <Sparkle/Sparkle.h>
#include <node_api.h>

// Electron loads this module on the AppKit main thread after app.whenReady().
static SPUStandardUpdaterController *controller;

static napi_value check(napi_env env, napi_callback_info info) {
    [controller checkForUpdates:nil];
    napi_value result;
    napi_get_undefined(env, &result);
    return result;
}

NAPI_MODULE_INIT() {
    controller = [[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO
        updaterDelegate:nil userDriverDelegate:nil];
    NSError *error = nil;
    if (![controller.updater startUpdater:&error]) {
        napi_throw_error(env, NULL, error.localizedDescription.UTF8String);
        return NULL;
    }
    napi_value action;
    napi_create_function(env, "checkForUpdates", NAPI_AUTO_LENGTH, check, NULL, &action);
    napi_set_named_property(env, exports, "checkForUpdates", action);
    return exports;
}
