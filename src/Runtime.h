#import <Foundation/Foundation.h>

// Finder doesn't inherit a login shell's PATH. Only look in known local
// installation locations, never in the current folder or a shared project.
static inline NSString *LocalPythonPath(void) {
    for (NSString *path in @[@"/opt/homebrew/bin/python3", @"/usr/local/bin/python3",
             @"/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
             @"/Library/Developer/CommandLineTools/usr/bin/python3",
             @"/Applications/Xcode.app/Contents/Developer/usr/bin/python3"]) {
        if ([NSFileManager.defaultManager isExecutableFileAtPath:path]) return path;
    }
    return nil;
}
