#import <Cocoa/Cocoa.h>

@interface ConversationExport : NSObject
// Titles only influence the document body. The destination is always an app-owned directory.
+ (NSURL *)write:(NSDictionary *)request toDirectory:(NSURL *)directory;
@end
