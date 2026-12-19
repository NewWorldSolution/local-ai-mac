#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// Keep Finder drops on the native side. Web content never receives a file URL
// that it can send back to create a grant.
@interface LibraryWebView : WKWebView
@property(copy) void (^fileDrop)(NSArray<NSURL *> *);
@property(copy) void (^dragState)(BOOL);
@end

@interface SourceLibrary : NSObject
@property(copy) void (^event)(NSDictionary *);
- (void)pickIn:(NSWindow *)window folders:(BOOL)folders target:(NSString *)target;
- (void)enterPathIn:(NSWindow *)window target:(NSString *)target;
- (void)confirmDrop:(NSArray<NSURL *> *)urls inWindow:(NSWindow *)window target:(NSString *)target;
- (void)command:(NSDictionary *)message;
- (void)stop;
@end
