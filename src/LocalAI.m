#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import "SourceLibrary.h"
#import "Runtime.h"
#import "ConversationExport.h"
#import <signal.h>
#import <sys/stat.h>
#import <fcntl.h>
#import <unistd.h>
@interface LocalDesk : NSObject<NSApplicationDelegate,WKScriptMessageHandler,WKNavigationDelegate,WKUIDelegate>
@property(strong) NSWindow *window;
@property(strong) SourceLibrary *sources;
@property(strong) WKWebView *web;
@property(strong) NSTask *task;
@property(strong) NSFileHandle *input,*output;
@property(strong) NSMutableData *buffer;
@property(strong) NSURL *startURL;
@property BOOL smoke,quitting,offline,gotStatus,loaded,workspaceWritable;
@property(strong) NSDictionary *pendingWorkspace;
@property(copy) NSString *pendingProjectRemoval;
@property(strong) NSOperationQueue *searchQueue;
@property(atomic,copy) NSString *searchID;
@end
@implementation LocalDesk
- (void)menus {
    NSMenu *bar=[NSMenu new]; NSApp.mainMenu=bar;
    NSMenu *(^section)(NSString *)=^NSMenu*(NSString *title){
        NSMenuItem *head=[bar addItemWithTitle:title action:nil keyEquivalent:@""];
        head.submenu=[[NSMenu alloc] initWithTitle:title];return head.submenu;
    };
    NSMenu *a=section(@"Local AI");
    [a addItemWithTitle:@"Settings…" action:@selector(settings:) keyEquivalent:@","].target=self;
    [a addItemWithTitle:@"Hide Local AI" action:@selector(hide:) keyEquivalent:@"h"];
    [a addItemWithTitle:@"Quit Local AI" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *f=section(@"File");
    [f addItemWithTitle:@"New Chat" action:@selector(newChat:) keyEquivalent:@"n"].target=self;
    [f addItemWithTitle:@"New Project…" action:@selector(createProject:) keyEquivalent:@"N"].target=self;
    [f addItemWithTitle:@"Search Chats…" action:@selector(findChats:) keyEquivalent:@"k"].target=self;
    [f addItemWithTitle:@"Export Chat…" action:@selector(exportChat:) keyEquivalent:@"e"].target=self;
    [f addItemWithTitle:@"Save Chat…" action:@selector(saveChat:) keyEquivalent:@"s"].target=self;
    [f addItemWithTitle:@"Compact Chat…" action:@selector(compactChat:) keyEquivalent:@""].target=self;
    [f addItem:[NSMenuItem separatorItem]];
    [f addItemWithTitle:@"Attach Files…" action:@selector(attach:) keyEquivalent:@"o"].target=self;
    [f addItemWithTitle:@"Add Folder…" action:@selector(addFolder:) keyEquivalent:@"O"].target=self;
    [f addItemWithTitle:@"Enter Path…" action:@selector(enterPath:) keyEquivalent:@""].target=self;
    [f addItemWithTitle:@"Import Instructions…" action:@selector(importInstructions:) keyEquivalent:@""].target=self;
    [f addItemWithTitle:@"Local Library…" action:@selector(openLibrary:) keyEquivalent:@"l"].target=self;
    [f addItem:[NSMenuItem separatorItem]];
    [f addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"];
    NSMenu *e=section(@"Edit");
    [e addItemWithTitle:@"Undo" action:NSSelectorFromString(@"undo:") keyEquivalent:@"z"];
    [e addItemWithTitle:@"Redo" action:NSSelectorFromString(@"redo:") keyEquivalent:@"Z"];
    [e addItem:[NSMenuItem separatorItem]];
    for (NSArray *spec in @[@[@"Cut",@"cut:",@"x"],@[@"Copy",@"copy:",@"c"],@[@"Paste",@"paste:",@"v"],@[@"Select All",@"selectAll:",@"a"]])
        [e addItemWithTitle:spec[0] action:NSSelectorFromString(spec[1]) keyEquivalent:spec[2]];
    NSMenu *w=section(@"Window");NSApp.windowsMenu=w;
    [w addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [w addItemWithTitle:@"Zoom" action:@selector(performZoom:) keyEquivalent:@""];
    NSMenu *help=section(@"Help");
    NSMenuItem *guide=[help addItemWithTitle:@"Local AI Help & Workflows" action:@selector(workflowGuide:) keyEquivalent:@"/"];
    guide.keyEquivalentModifierMask=NSEventModifierFlagCommand|NSEventModifierFlagShift;
    guide.target=self;
}
- (void)workflowGuide:(id)sender {
    if(!self.window.attachedSheet)[self.web evaluateJavaScript:@"window.localHelp()" completionHandler:nil];
}
- (void)createProject:(id)sender { [self.web evaluateJavaScript:@"window.localAction('project')" completionHandler:nil]; }
- (void)settings:(id)sender { [self.web evaluateJavaScript:@"window.localAction('settings')" completionHandler:nil]; }
- (void)findChats:(id)sender { [self.web evaluateJavaScript:@"window.localAction('search')" completionHandler:nil]; }
- (void)exportChat:(id)sender { [self.web evaluateJavaScript:@"window.localAction('export')" completionHandler:nil]; }
- (void)attach:(id)sender { [self.web evaluateJavaScript:@"window.localSources('files')" completionHandler:nil]; }
- (void)addFolder:(id)sender { [self.web evaluateJavaScript:@"window.localSources('folders')" completionHandler:nil]; }
- (void)enterPath:(id)sender { [self.web evaluateJavaScript:@"window.localSources('path')" completionHandler:nil]; }
- (void)importInstructions:(id)sender { [self.web evaluateJavaScript:@"window.localInstructions()" completionHandler:nil]; }
- (void)openLibrary:(id)sender { [self.web evaluateJavaScript:@"window.localSources('library')" completionHandler:nil]; }
- (void)newChat:(id)sender { [self.web evaluateJavaScript:@"window.newLocalChat()" completionHandler:nil]; }
- (void)sendEvent:(NSDictionary*)d {
    if(self.quitting)return;
    [self.web callAsyncJavaScript:@"window.receive(eventData)" arguments:@{@"eventData":d} inFrame:nil
                    inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)unavailable {
    self.offline=YES;
    if(self.loaded)[self sendEvent:@{@"kind":@"offline",@"text":@"Local worker unavailable. Install Python 3.9 or newer and reopen Local AI Mac. See Help for setup."}];
}
- (void)processBytes:(NSData *)data {
    if(self.quitting)return;
    if(!data.length){[self unavailable];return;}
    [self.buffer appendData:data];
    while (self.buffer.length) {
        const void *p=self.buffer.bytes;
        const void *nl=memchr(p,'\n',self.buffer.length);
        if(!nl)break;
        NSUInteger len=(const char*)nl-(const char*)p;
        NSData *line=[self.buffer subdataWithRange:NSMakeRange(0,len)];
        [self.buffer replaceBytesInRange:NSMakeRange(0,len+1) withBytes:NULL length:0];
        NSDictionary *obj=[NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
        if(![obj isKindOfClass:NSDictionary.class])continue;
        [self sendEvent:obj];
        if(self.smoke && [obj[@"kind"] isEqual:@"status"] && !self.gotStatus){
            self.gotStatus=YES;
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW,500*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
                [self.web evaluateJavaScript:@"window.smokeState()" completionHandler:^(id state,NSError *error){
                    printf("Native bridge: %s\n",[(error?error.localizedDescription:[state description]) UTF8String]);fflush(stdout);
                    [NSApp terminate:nil];
                }];
            });
        }
    }
}
- (void)startWorker {
    NSPipe *out=[NSPipe pipe], *in=[NSPipe pipe];
    self.buffer=[NSMutableData data];self.input=in.fileHandleForWriting;self.output=out.fileHandleForReading;
    NSString *python=LocalPythonPath();
    if(!python){[self unavailable];return;}
    self.task=[NSTask new];self.task.executableURL=[NSURL fileURLWithPath:python];
    self.task.arguments=@[@"-I",@"-B",@"-S",@"-u",[NSBundle.mainBundle pathForResource:@"worker" ofType:@"py"]];
    self.task.standardInput=in;self.task.standardOutput=out;self.task.standardError=[NSFileHandle fileHandleWithNullDevice];
    __weak LocalDesk *weakSelf=self;
    self.output.readabilityHandler=^(NSFileHandle *h){
        NSData *bytes=h.availableData;
        if(!bytes.length)h.readabilityHandler=nil;
        dispatch_async(dispatch_get_main_queue(),^{[weakSelf processBytes:bytes];});
    };
    if(![self.task launchAndReturnError:nil])[self unavailable];
}
- (void)compactChat:(id)sender {
    [self.web evaluateJavaScript:@"window.compactLocalChat()" completionHandler:nil];
}
- (void)saveChat:(id)sender {
    [self.web evaluateJavaScript:@"window.saveLocalChat()" completionHandler:nil];
}
- (NSURL *)sessionRoot:(BOOL)create {
    return [self appFolder:@"Sessions" create:create];
}
- (NSURL *)appFolder:(NSString *)leaf create:(BOOL)create {
    NSFileManager *fm=NSFileManager.defaultManager;
    NSURL *support=[fm URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:create error:nil];
    if (!support) return nil;
    NSURL *dir=support;
    for(NSString *component in @[@"Local AI Mac",leaf]){
        dir=[dir URLByAppendingPathComponent:component isDirectory:YES];
        if(create && ![fm createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:nil])return nil;
        NSDictionary *a=[fm attributesOfItemAtPath:dir.path error:nil];
        if(a && ![a[NSFileType] isEqual:NSFileTypeDirectory])return nil;
    }
    return dir;
}
- (BOOL)validKey:(id)key {
    if(![key isKindOfClass:NSString.class] || [key length]!=32)return NO;
    NSCharacterSet *bad=[NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"].invertedSet;
    return [key rangeOfCharacterFromSet:bad].location==NSNotFound;
}
- (NSDictionary *)sessionRecord:(NSURL *)url {
    if(![self validKey:url.lastPathComponent.stringByDeletingPathExtension])return nil;
    NSDictionary *attrs=[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:nil];
    if(![attrs[NSFileType] isEqual:NSFileTypeRegular] || [attrs[NSFileSize] unsignedLongLongValue]>16*1024*1024)return nil;
    NSData *data=[NSData dataWithContentsOfURL:url];
    if(!data)return nil;
    NSDictionary *value=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if(![value isKindOfClass:NSDictionary.class] || ![value[@"version"] isEqual:@1] ||
       ![value[@"id"] isEqual:url.lastPathComponent.stringByDeletingPathExtension] ||
       ![value[@"name"] isKindOfClass:NSString.class] || ![value[@"updated"] isKindOfClass:NSNumber.class] ||
       ![value[@"picks"] isKindOfClass:NSArray.class] || ![value[@"turns"] isKindOfClass:NSArray.class])return nil;
    return value;
}
- (NSDictionary *)summaryForRecord:(NSDictionary *)record {
    return @{@"id":record[@"id"],@"name":record[@"name"],@"updated":record[@"updated"],@"pair":@([record[@"picks"] count]==2),
        @"project":[self validKey:record[@"project"]]?record[@"project"]:@"",
        @"pinned":@([record[@"pinned"] isEqual:@YES]),@"archived":@([record[@"archived"] isEqual:@YES])};
}
- (void)sessions:(NSDictionary *)d {
    NSString *act=d[@"action"];
    NSString *key=[self validKey:d[@"id"]]?d[@"id"]:@"";
    NSFileManager *fm=NSFileManager.defaultManager;
    NSURL *root=[self sessionRoot:[act isEqual:@"saveSession"]];
    void (^fail)(NSString *)=^(NSString *message){
        [self sendEvent:@{@"kind":@"sessionError",@"action":act,@"id":key,@"text":message}];
    };
    if(!root){fail(@"Cannot access the local session folder.");return;}
    if([act isEqual:@"listSessions"]){
        NSMutableArray *out=[NSMutableArray array];
        NSInteger skipped=0;
        if([fm fileExistsAtPath:root.path]){
            NSArray<NSURL *> *files=[fm contentsOfDirectoryAtURL:root includingPropertiesForKeys:nil options:NSDirectoryEnumerationSkipsHiddenFiles error:nil];
            if(!files){fail(@"Cannot read saved chats.");return;}
            for(NSURL *url in files) @autoreleasepool {
                if(![url.pathExtension isEqual:@"json"] || ![self validKey:url.lastPathComponent.stringByDeletingPathExtension])continue;
                NSDictionary *r=[self sessionRecord:url];
                if(r)[out addObject:[self summaryForRecord:r]];
                else skipped++;
            }
        }
        [self sendEvent:@{@"kind":@"sessions",@"items":out,@"skipped":@(skipped)}];
        return;
    }
    if(!key.length){fail(@"Missing chat identifier.");return;}
    NSURL *file=[root URLByAppendingPathComponent:[key stringByAppendingPathExtension:@"json"]];
    if([act isEqual:@"openSession"]){
        NSDictionary *record=[self sessionRecord:file];
        if(!record){fail(@"This saved chat is missing or unreadable.");return;}
        [self sendEvent:@{@"kind":@"sessionOpened",@"record":record}];
        return;
    }
    if([act isEqual:@"deleteSession"]){
        struct stat st;
        NSDictionary *old=[self sessionRecord:file];
        if(![d[@"confirmed"] isEqual:@YES]||![old[@"updated"] isEqual:d[@"previous"]]||
           lstat(file.fileSystemRepresentation,&st)!=0||!S_ISREG(st.st_mode)||st.st_nlink!=1||
           st.st_uid!=getuid()||unlink(file.fileSystemRepresentation)!=0){
            fail(@"The chat changed or could not be deleted. Reopen and try again.");return;
        }
        [self sendEvent:@{@"kind":@"chatDeleted",@"id":key}];return;
    }
    if([act isEqual:@"showSession"]){
        if(![fm fileExistsAtPath:file.path]){fail(@"This saved file is missing.");return;}
        [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[file]];
        return;
    }
    if(![act isEqual:@"saveSession"])return;
    NSDictionary *body=d[@"record"];
    if(![body isKindOfClass:NSDictionary.class] || ![body[@"name"] isKindOfClass:NSString.class] ||
       ![body[@"name"] length] || [body[@"name"] length]>100 ||
       ![body[@"turns"] isKindOfClass:NSArray.class] || ![body[@"turns"] count] ||
       ![body[@"picks"] isKindOfClass:NSArray.class] || ![body[@"limits"] isKindOfClass:NSDictionary.class]){
        fail(@"Unable to save this conversation.");return;
    }
    // Never replace an unrelated file or recreate a record moved out of the library.
    if([fm fileExistsAtPath:file.path]){
        NSDictionary *old=[self sessionRecord:file];
        if(!old || ![old[@"updated"] isEqual:d[@"previous"]]){
            fail(@"The file changed on disk. Save a separate copy.");return;
        }
    }else if(d[@"previous"]){
        fail(@"The saved file moved. Save a separate copy.");return;
    }
    NSDictionary *record=@{@"version":@1,@"id":key,@"updated":@((long long)(NSDate.date.timeIntervalSince1970*1000)),
        @"name":body[@"name"],@"limits":body[@"limits"],@"picks":body[@"picks"],@"turns":body[@"turns"],
        @"project":[self validKey:body[@"project"]]?body[@"project"]:@"",
        @"pinned":@([body[@"pinned"] isEqual:@YES]),@"archived":@([body[@"archived"] isEqual:@YES]),
        @"origin":[body[@"origin"] isKindOfClass:NSString.class]?body[@"origin"]:@"",
        @"compact":body[@"compact"]?:NSNull.null};
    NSData *bytes=[NSJSONSerialization dataWithJSONObject:record options:NSJSONWritingPrettyPrinted error:nil];
    if(!bytes || bytes.length>16*1024*1024){fail(@"Chat exceeds the 16 MB file limit. Start a new chat.");return;}
    if(![bytes writeToURL:file options:NSDataWritingAtomic error:nil]){
        fail(@"Could not save this chat. Check available disk space.");return;
    }
    [self sendEvent:@{@"kind":@"sessionSaved",@"item":[self summaryForRecord:record]}];
}
// Project records never contain reader grants. All storage locations are fixed here.
- (NSURL *)workspaceFile:(BOOL)create {
    return [[self appFolder:@"Workspace" create:create] URLByAppendingPathComponent:@"Desktop.json"];
}
- (void)workspaceProblem:(NSString *)message {
    [self sendEvent:@{@"kind":@"workspaceError",@"text":message}];
}
- (void)flushWorkspace {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(flushWorkspace) object:nil];
    if(!self.pendingWorkspace || !self.workspaceWritable)return;
    NSURL *file=[self workspaceFile:YES];
    NSDictionary *attrs=file?[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:nil]:nil;
    NSData *data=[NSJSONSerialization dataWithJSONObject:self.pendingWorkspace options:NSJSONWritingWithoutEscapingSlashes error:nil];
    if(!file || (attrs && ![attrs[NSFileType] isEqual:NSFileTypeRegular]) || !data.length ||
       data.length>16*1024*1024 || ![data writeToURL:file options:NSDataWritingAtomic error:nil]){
        [self workspaceProblem:@"Could not save workspace changes, including agents. Check local storage and workspace size."];return;
    }
    self.pendingWorkspace=nil;
    [self sendEvent:@{@"kind":@"workspaceStored",@"projectID":self.pendingProjectRemoval?:@""}];
    self.pendingProjectRemoval=nil;
}
- (NSDictionary *)matchRecord:(NSDictionary *)record query:(NSString *)query {
    NSDictionary *(^match)(id,NSInteger)=^NSDictionary *(id text,NSInteger turn){
        if(![text isKindOfClass:NSString.class])return nil;
        NSRange found=[text rangeOfString:query options:NSCaseInsensitiveSearch|NSDiacriticInsensitiveSearch];
        if(found.location==NSNotFound)return nil;
        NSUInteger begin=found.location>42?found.location-42:0;
        NSRange part=NSMakeRange(begin,MIN([text length]-begin,152));
        NSString *sample=[text substringWithRange:[text rangeOfComposedCharacterSequencesForRange:part]];
        return @{@"id":record[@"id"],@"turn":@(turn),@"snippet":sample};
    };
    NSInteger index=0;
    for(id turn in record[@"turns"]){
        if([turn isKindOfClass:NSDictionary.class]){
            NSDictionary *hit=match(turn[@"prompt"],index);
            if(hit)return hit;
            for(NSString *field in @[@"outputs",@"references"]){
                if(![turn[field] isKindOfClass:NSArray.class])continue;
                for(id item in turn[field]){
                    if(![item isKindOfClass:NSDictionary.class])continue;
                    hit=match(item[@"text"]?:item[@"name"],index);
                    if(hit)return hit;
                }
            }
        }
        index++;
    }
    id compact=record[@"compact"];
    if([compact isKindOfClass:NSDictionary.class]){
        NSDictionary *hit=match(compact[@"text"],-1);
        if(hit)return hit;
    }
    return match(record[@"name"],-1);
}
- (void)searchChats:(NSDictionary *)request {
    [self.searchQueue cancelAllOperations];
    self.searchID=nil;
    NSString *q=request[@"query"],*key=request[@"key"];
    if(![self validKey:key] || ![q isKindOfClass:NSString.class] || !q.length || q.length>200)return;
    self.searchID=key;
    NSURL *root=[self sessionRoot:NO];
    __weak LocalDesk *weakSelf=self;
    [self.searchQueue addOperationWithBlock:^{
        LocalDesk *desk=weakSelf;
        if(!desk)return;
        NSMutableArray *results=[NSMutableArray array];
        NSArray *files=root?[NSFileManager.defaultManager contentsOfDirectoryAtURL:root
            includingPropertiesForKeys:nil options:NSDirectoryEnumerationSkipsHiddenFiles error:nil]:nil;
        for(NSURL *url in files) @autoreleasepool {
            if(![desk.searchID isEqual:key])return;
            if(![url.pathExtension isEqual:@"json"])continue;
            NSDictionary *r=[desk sessionRecord:url];
            if(!r)continue;
            NSDictionary *hit=[desk matchRecord:r query:q];
            if(hit)[results addObject:hit];
        }
        dispatch_async(dispatch_get_main_queue(),^{
            if([desk.searchID isEqual:key])[desk sendEvent:@{@"kind":@"searchMatches",@"key":key,@"results":results}];
        });
    }];
}
- (void)workspace:(NSDictionary *)d {
    NSString *act=d[@"action"];
    if([act isEqual:@"searchSessions"]){[self searchChats:d];return;}
    if([act isEqual:@"appearance"]){
        NSString *theme=d[@"theme"];
        self.window.appearance=[theme isEqual:@"system"]?nil:[NSAppearance appearanceNamed:
            [theme isEqual:@"dark"]?NSAppearanceNameDarkAqua:NSAppearanceNameAqua];
        return;
    }
    if([act isEqual:@"exportChat"]){
        NSURL *file=nil;
        @try { file=[ConversationExport write:d toDirectory:[self appFolder:@"Exports" create:YES]]; }
        @catch(NSException *exception){ file=nil; }
        if(file)[NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[file]];
        [self sendEvent:@{@"kind":@"exportComplete",@"ok":@(file!=nil)}];
        return;
    }
    if([act isEqual:@"loadWorkspace"]){
        NSURL *file=[self workspaceFile:NO];
        NSFileManager *fm=NSFileManager.defaultManager;
        NSDictionary *state=nil;
        if(file && ![fm fileExistsAtPath:file.path])state=@{@"version":@1};
        else if(file){
            NSDictionary *attrs=[fm attributesOfItemAtPath:file.path error:nil];
            if([attrs[NSFileType] isEqual:NSFileTypeRegular] && [attrs[NSFileSize] unsignedLongLongValue]<=16*1024*1024){
                NSData *data=[NSData dataWithContentsOfURL:file];
                id candidate=data?[NSJSONSerialization JSONObjectWithData:data options:0 error:nil]:nil;
                if([candidate isKindOfClass:NSDictionary.class] && [candidate[@"version"] isEqual:@1] &&
                   [candidate[@"projects"] isKindOfClass:NSArray.class] && [candidate[@"settings"] isKindOfClass:NSDictionary.class] &&
                   [candidate[@"drafts"] isKindOfClass:NSArray.class])state=candidate;
            }
        }
        self.workspaceWritable=state!=nil;
        [self sendEvent:@{@"kind":@"workspaceLoaded",@"state":state?:NSNull.null}];
        return;
    }
    NSDictionary *state=d[@"state"];
    if(!self.workspaceWritable || ![state isKindOfClass:NSDictionary.class] || ![state[@"version"] isEqual:@1] ||
       ![state[@"projects"] isKindOfClass:NSArray.class] || ![state[@"settings"] isKindOfClass:NSDictionary.class] ||
       ![state[@"drafts"] isKindOfClass:NSArray.class]){
        [self workspaceProblem:@"Could not update the local workspace. The saved version is unchanged."];return;
    }
    self.pendingWorkspace=state;
    self.pendingProjectRemoval=([d[@"removal"] isEqual:@YES] && [d[@"projectID"] isKindOfClass:NSString.class])?d[@"projectID"]:nil;
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(flushWorkspace) object:nil];
    if([d[@"draftOnly"] isEqual:@YES])[self performSelector:@selector(flushWorkspace) withObject:nil afterDelay:.4];
    else [self flushWorkspace];
}
// A one-time copy of the specific file picked in AppKit. No path or grant
// crosses the bridge, and instructions can never request additional files.
- (NSString *)markdownText:(NSURL *)url {
    const off_t limit=512*1024;
    NSNumber *local=nil;
    struct stat item,opened,after;
    if(!url.isFileURL || ![@[@"md",@"markdown"] containsObject:url.pathExtension.lowercaseString] ||
       ![url getResourceValue:&local forKey:NSURLVolumeIsLocalKey error:nil] || !local.boolValue ||
       lstat(url.fileSystemRepresentation,&item)!=0 || !S_ISREG(item.st_mode) ||
       item.st_nlink!=1 || (item.st_flags & (SF_DATALESS | UF_HIDDEN)) ||
       item.st_size<1 || item.st_size>limit)return nil;
    int fd=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW_ANY|O_CLOEXEC|O_NONBLOCK);
    if(fd<0)return nil;
    NSMutableData *data=[NSMutableData data];
    BOOL ok=fstat(fd,&opened)==0 && S_ISREG(opened.st_mode) && opened.st_nlink==1 &&
        opened.st_dev==item.st_dev && opened.st_ino==item.st_ino && opened.st_size==item.st_size &&
        !(opened.st_flags & (SF_DATALESS | UF_HIDDEN));
    while(ok && data.length<(NSUInteger)item.st_size){
        char buffer[16384];
        ssize_t n=read(fd,buffer,MIN(sizeof(buffer),(NSUInteger)item.st_size-data.length));
        if(n<0 && errno==EINTR)continue;
        if(n<=0 || memchr(buffer,0,(size_t)n)){ok=NO;break;}
        [data appendBytes:buffer length:(NSUInteger)n];
    }
    ok=ok && fstat(fd,&after)==0 && after.st_size==opened.st_size &&
        after.st_mtimespec.tv_sec==opened.st_mtimespec.tv_sec &&
        after.st_mtimespec.tv_nsec==opened.st_mtimespec.tv_nsec;
    close(fd);
    return ok?[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]:nil;
}
- (void)pickInstructions:(NSString *)request {
    if(self.window.attachedSheet){
        [self sendEvent:@{@"kind":@"markdownPicked",@"request":request,@"cancelled":@YES}];return;
    }
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.title=@"Import instructions";
    panel.message=@"Choose one downloaded Markdown file up to 512 KB. Review the text before using it. Linked files and scripts are ignored.";
    panel.prompt=@"Review";
    UTType *md=[UTType typeWithFilenameExtension:@"md"];
    UTType *markdown=[UTType typeWithFilenameExtension:@"markdown"];
    if(md && markdown)panel.allowedContentTypes=@[md,markdown];
    panel.canChooseDirectories=NO;panel.canChooseFiles=YES;panel.canCreateDirectories=NO;
    panel.allowsMultipleSelection=NO;panel.resolvesAliases=NO;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        if(result!=NSModalResponseOK){
            [self sendEvent:@{@"kind":@"markdownPicked",@"request":request,@"cancelled":@YES}];return;
        }
        NSURL *url=panel.URL;
        NSString *text=[self markdownText:url];
        if(!text.length){
            [self sendEvent:@{@"kind":@"markdownPicked",@"request":request,
                @"error":@"Choose a downloaded, local UTF-8 .md or .markdown file up to 512 KB. Empty files, links and placeholders are skipped."}];return;
        }
        [self sendEvent:@{@"kind":@"markdownPicked",@"request":request,@"text":text,
            @"name":url.lastPathComponent,@"parent":url.URLByDeletingLastPathComponent.lastPathComponent?:@""}];
    }];
}
// The WebView never supplies a filesystem path. Device settings are
// independent of project folders, source grants and the signed bundle.
- (void)storeModelsDirectory:(NSURL *)url {
    NSURL *dir=[self appFolder:@"Device" create:YES];
    NSURL *file=[dir URLByAppendingPathComponent:@"Models.json"];
    NSFileManager *fm=NSFileManager.defaultManager;
    NSNumber *local=nil;
    if(url && (!url.isFileURL || ![url getResourceValue:&local forKey:NSURLVolumeIsLocalKey error:nil] ||
         !local.boolValue || ![fm fileExistsAtPath:[[url URLByAppendingPathComponent:@"manifests"] path]] ||
         ![fm fileExistsAtPath:[[url URLByAppendingPathComponent:@"blobs"] path]])){
        [self sendEvent:@{@"kind":@"deviceNote",@"text":@"Choose the local Ollama models folder containing manifests and blobs."}];return;
    }
    NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"folder":url.path?:@""} options:0 error:nil];
    if(!file || ![data writeToURL:file options:NSDataWritingAtomic error:nil]){
        [self sendEvent:@{@"kind":@"deviceNote",@"text":@"Could not save this Mac’s model location."}];return;
    }
    [self sendEvent:@{@"kind":@"deviceChanged"}];
}
- (void)chooseModelsDirectory {
    if(self.window.attachedSheet)return;
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.title=@"Choose Ollama models folder";
    panel.message=@"Choose the existing local folder containing manifests and blobs. Local AI Mac will remember this location on this Mac.";
    panel.prompt=@"Use models here";
    panel.canChooseFiles=NO;panel.canChooseDirectories=YES;panel.canCreateDirectories=NO;
    panel.allowsMultipleSelection=NO;panel.resolvesAliases=NO;panel.showsHiddenFiles=YES;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        if(result==NSModalResponseOK && panel.URL)[self storeModelsDirectory:panel.URL];
    }];
}
- (void)userContentController:(WKUserContentController *)cc didReceiveScriptMessage:(WKScriptMessage *)msg {
    if(!msg.frameInfo.mainFrame || ![msg.body isKindOfClass:NSDictionary.class] || self.quitting)return;
    self.loaded=YES;
    NSDictionary *d=msg.body;
    NSString *act=d[@"action"];
    if([act isEqual:@"modelsDirectory"] || [act isEqual:@"defaultModelsDirectory"]){
        if(!self.smoke){
            if([act isEqual:@"modelsDirectory"])[self chooseModelsDirectory];
            else [self storeModelsDirectory:nil];
        }
        return;
    }
    if([act isEqual:@"importMarkdown"]){
        if(!self.smoke && [self validKey:d[@"request"]])[self pickInstructions:d[@"request"]];
        return;
    }
    if([@[@"loadWorkspace",@"storeWorkspace",@"searchSessions",@"exportChat",@"appearance"] containsObject:act]){
        if(!self.smoke)[self workspace:d];
        return;
    }
    if([act isEqual:@"enterPath"]){
        if(!self.smoke && [self validKey:d[@"target"]])
            [self.sources enterPathIn:self.window target:d[@"target"]];
        return;
    }
    if([act isEqual:@"pickFiles"] || [act isEqual:@"pickFolders"]){
        if(!self.smoke && [self validKey:d[@"target"]])
            [self.sources pickIn:self.window folders:[act isEqual:@"pickFolders"] target:d[@"target"]];
        return;
    }
    if([act isKindOfClass:NSString.class] && [act hasPrefix:@"source"]){
        if(!self.smoke)[self.sources command:d];
        return;
    }
    if([act isEqual:@"copy"] && [d[@"text"] isKindOfClass:NSString.class]){
        NSPasteboard *p=NSPasteboard.generalPasteboard;[p clearContents];[p setString:d[@"text"] forType:NSPasteboardTypeString];return;
    }
    if([@[@"listSessions",@"openSession",@"saveSession",@"showSession",@"deleteSession"] containsObject:act]){
        if(!self.smoke)[self sessions:d];
        return;
    }
    if(![@[@"status",@"run",@"cancel"] containsObject:act])return;
    if(self.smoke && ![act isEqual:@"status"])return;
    if(self.offline || !self.task.running){[self unavailable];return;}
    NSMutableData *packet=[[NSJSONSerialization dataWithJSONObject:d options:0 error:nil] mutableCopy];
    if(!packet)return;
    [packet appendBytes:"\n" length:1];
    if(![self.input writeData:packet error:nil])[self unavailable];
}
- (void)webView:(WKWebView *)webView runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))complete {
    if(!frame.mainFrame||webView!=self.web||![frame.request.URL isEqual:self.startURL]||self.smoke||self.window.attachedSheet){complete(NO);return;}
    NSAlert *prompt=[NSAlert new];prompt.messageText=message;
    [prompt addButtonWithTitle:@"Cancel"];[prompt addButtonWithTitle:@"Delete"];
    complete([prompt runModal]==NSAlertSecondButtonReturn);
}
- (void)webView:(WKWebView *)w decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))handler {
    handler(a.targetFrame.mainFrame && [a.request.URL isEqual:self.startURL] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    if(!self.quitting){
        if(self.task.running)[self.task terminate];
        [NSApp terminate:nil];
    }
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    self.searchQueue=[NSOperationQueue new];self.searchQueue.maxConcurrentOperationCount=1;
    [self menus];
    NSRect frame=NSScreen.mainScreen.visibleFrame;
    self.window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,MIN(1130,frame.size.width-60),MIN(760,frame.size.height-90))
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title=@"Local AI Mac";self.window.releasedWhenClosed=NO;
    self.window.contentMinSize=NSMakeSize(750,530);
    self.window.appearance=[NSAppearance appearanceNamed:NSAppearanceNameAqua];
    WKWebViewConfiguration *config=[WKWebViewConfiguration new];
    config.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;
    [config.userContentController addScriptMessageHandler:self name:@"desk"];
    LibraryWebView *view=[[LibraryWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    self.web=view;
    if(!self.smoke){
        self.sources=[SourceLibrary new];
        __weak LocalDesk *weakSelf=self;
        self.sources.event=^(NSDictionary *event){[weakSelf sendEvent:event];};
        view.dragState=^(BOOL active){
            [weakSelf sendEvent:@{@"kind":@"sourceDrag",@"active":@(active)}];
        };
        view.fileDrop=^(NSArray<NSURL *> *urls){
            LocalDesk *desk=weakSelf;
            [desk.web evaluateJavaScript:@"window.canAddSources()" completionHandler:^(id answer,NSError *error){
                if(!error && [desk validKey:answer])[desk.sources confirmDrop:urls inWindow:desk.window target:answer];
                else [desk sendEvent:@{@"kind":@"sourceWarning",@"text":@"Finish the current task before adding files."}];
            }];
        };
        [view registerForDraggedTypes:[view.registeredDraggedTypes arrayByAddingObject:NSPasteboardTypeFileURL]];
    }
    self.web.UIDelegate=self;self.web.navigationDelegate=self;self.window.contentView=self.web;
    [self startWorker];
    self.startURL=[NSBundle.mainBundle URLForResource:@"index" withExtension:@"html"];
    [self.web loadFileURL:self.startURL allowingReadAccessToURL:self.startURL.URLByDeletingLastPathComponent];
    if(self.smoke){
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,12*NSEC_PER_SEC),dispatch_get_main_queue(),^{
            printf("Native self-test timed out\n");[NSApp terminate:nil];
        });
    }else{
        [self.window center];[self.window makeKeyAndOrderFront:nil];[NSApp activate];
    }
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {return YES;}
- (void)applicationWillTerminate:(NSNotification *)n {
    [self.searchQueue cancelAllOperations];
    [self flushWorkspace];
    self.quitting=YES;
    [self.sources stop];
    self.output.readabilityHandler=nil;
    [self.input closeAndReturnError:nil];
    if(self.task.running)[self.task terminate];
}
@end
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        umask(0077);
        signal(SIGPIPE,SIG_IGN);
        NSApplication *app=[NSApplication sharedApplication];
        LocalDesk *desk=[LocalDesk new];
        desk.smoke=(argc==2 && !strcmp(argv[1],"--self-test"));
        [app setActivationPolicy:desk.smoke?NSApplicationActivationPolicyAccessory:NSApplicationActivationPolicyRegular];
        app.delegate=desk;[app run];
    }
    return 0;
}
