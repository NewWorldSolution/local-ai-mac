#import "SourceLibrary.h"
#import "Runtime.h"
#import <sys/stat.h>

@implementation LibraryWebView
- (BOOL)hasFiles:(id<NSDraggingInfo>)sender {
    return [sender.draggingPasteboard availableTypeFromArray:@[NSPasteboardTypeFileURL]] != nil;
}
- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender {
    if(![self hasFiles:sender]) return [super draggingEntered:sender];
    if(self.dragState)self.dragState(YES);
    return NSDragOperationCopy;
}
- (NSDragOperation)draggingUpdated:(id<NSDraggingInfo>)sender {
    return [self hasFiles:sender] ? NSDragOperationCopy : [super draggingUpdated:sender];
}
- (void)draggingExited:(id<NSDraggingInfo>)sender {
    if(self.dragState)self.dragState(NO);
    if(![self hasFiles:sender])[super draggingExited:sender];
}
- (BOOL)prepareForDragOperation:(id<NSDraggingInfo>)sender {
    return [self hasFiles:sender] || [super prepareForDragOperation:sender];
}
- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender {
    if(![self hasFiles:sender])return [super performDragOperation:sender];
    if(self.dragState)self.dragState(NO);
    NSArray *urls=[sender.draggingPasteboard readObjectsForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey:@YES}];
    if(!urls.count || !self.fileDrop)return NO;
    dispatch_async(dispatch_get_main_queue(),^{self.fileDrop(urls);});
    return YES;
}
@end

@interface SourceLibrary ()
@property(strong) NSTask *task;
@property(strong) NSFileHandle *input,*output;
@property(strong) NSMutableData *buffer;
@property BOOL stopped;
@end

@implementation SourceLibrary
- (void)warn:(NSString *)message {
    if(self.event)self.event(@{@"kind":@"sourceWarning",@"text":message});
}
- (void)disconnected:(NSTask *)task {
    if(task!=self.task || self.stopped)return;
    self.output.readabilityHandler=nil;
    [self.input closeAndReturnError:nil];
    if(task.running)[task terminate];
    self.task=nil;
    self.input=nil;
    self.output=nil;
    if(self.event)self.event(@{@"kind":@"sourceOffline",
        @"text":@"The local file reader stopped. Access was cleared. Try adding your sources again."});
}
- (void)received:(NSData *)data from:(NSTask *)task {
    if(self.stopped || task!=self.task)return;
    if(!data.length){[self disconnected:task];return;}
    [self.buffer appendData:data];
    if(self.buffer.length>2*1024*1024){[self disconnected:task];return;}
    while(self.buffer.length){
        const char *bytes=self.buffer.bytes;
        const char *nl=memchr(bytes,'\n',self.buffer.length);
        if(!nl)break;
        NSUInteger len=nl-bytes;
        NSData *line=[self.buffer subdataWithRange:NSMakeRange(0,len)];
        [self.buffer replaceBytesInRange:NSMakeRange(0,len+1) withBytes:NULL length:0];
        NSDictionary *packet=[NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
        if(![packet isKindOfClass:NSDictionary.class] ||
           ![@[@"sourceAdded",@"sourceUpdate",@"sourceRemoved",@"sourceResults",@"sourceWarning"] containsObject:packet[@"kind"]])continue;
        if(self.event)self.event(packet);
    }
}
- (BOOL)start {
    if(self.stopped)return NO;
    if(self.task.running)return YES;
    if(self.task)[self disconnected:self.task];
    NSPipe *out=[NSPipe pipe], *in=[NSPipe pipe];
    self.buffer=[NSMutableData data];
    self.input=in.fileHandleForWriting;
    self.output=out.fileHandleForReading;
    NSTask *task=[NSTask new];
    self.task=task;
    NSString *python=LocalPythonPath();
    if(!python){[self warn:@"Install Python 3.9 or newer and reopen Local AI Mac."];return NO;}
    // The policy also applies to the PDF and Word converters. Do not retry
    // without these restrictions if the system cannot launch the reader.
    task.executableURL=[NSURL fileURLWithPath:@"/usr/bin/sandbox-exec"];
    task.arguments=@[@"-p",@"(version 1) (allow default) (deny file-write*) (deny network*)",
                     python,@"-I",@"-B",@"-S",@"-u",
                     [NSBundle.mainBundle pathForResource:@"reader" ofType:@"py"]];
    task.currentDirectoryURL=[NSURL fileURLWithPath:@"/" isDirectory:YES];
    task.environment=@{@"PATH":@"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",@"LANG":@"en_US.UTF-8"};
    task.standardInput=in;
    task.standardOutput=out;
    task.standardError=NSFileHandle.fileHandleWithNullDevice;
    __weak SourceLibrary *weakSelf=self;
    __weak NSTask *weakTask=task;
    self.output.readabilityHandler=^(NSFileHandle *h){
        NSData *bytes=h.availableData;
        if(!bytes.length)h.readabilityHandler=nil;
        dispatch_async(dispatch_get_main_queue(),^{[weakSelf received:bytes from:weakTask];});
    };
    if(![task launchAndReturnError:nil]){[self disconnected:task];return NO;}
    return YES;
}
- (void)write:(NSDictionary *)message {
    NSMutableData *data=[[NSJSONSerialization dataWithJSONObject:message options:0 error:nil] mutableCopy];
    if(!data || data.length>128*1024){[self warn:@"Shorten your search and try again."];return;}
    [data appendBytes:"\n" length:1];
    if(![self.input writeData:data error:nil])[self disconnected:self.task];
}
- (void)command:(NSDictionary *)message {
    // No browser message, chat record or model output can specify a filesystem path.
    NSString *act=message[@"action"];
    if(![@[@"sourceRevoke",@"sourceRefresh",@"sourceSearch",@"sourceCancel"] containsObject:act])return;
    if(!self.task.running){
        if(self.task)[self disconnected:self.task];
        else if(self.event)self.event(@{@"kind":@"sourceOffline",@"text":@"Choose the source again."});
        return;
    }
    NSMutableDictionary *safe=[@{@"action":act} mutableCopy];
    for(NSString *key in @[@"id",@"ids",@"request",@"query",@"purpose",@"pins"]){
        if(message[key])safe[key]=message[key];
    }
    [self write:safe];
}
- (void)grant:(NSArray<NSURL *> *)urls target:(NSString *)target {
    if(self.stopped)return;
    if(urls.count>16){[self warn:@"Select up to 16 files or folders at a time."];return;}
    for(NSURL *url in urls){
        NSNumber *local=nil;
        struct stat st;
        if(!url.isFileURL || !url.path.length || [url.path isEqual:@"/"] ||
           ![url getResourceValue:&local forKey:NSURLVolumeIsLocalKey error:nil] || !local.boolValue ||
           lstat(url.fileSystemRepresentation,&st)!=0 || (!S_ISREG(st.st_mode) && !S_ISDIR(st.st_mode)) ||
           (st.st_flags & (SF_DATALESS | UF_HIDDEN)) != 0){
            [self warn:@"Choose a downloaded file or folder on a local disk. Links and hidden items are skipped."];
            continue;
        }
        if(![self start])return;
        [self write:@{@"action":@"sourceGrant",@"target":target,@"id":NSUUID.UUID.UUIDString,
                      @"path":url.path,@"folder":@(S_ISDIR(st.st_mode)),
                      @"dev":@((uint32_t)st.st_dev).stringValue,@"ino":@(st.st_ino).stringValue}];
    }
}
- (void)pickIn:(NSWindow *)window folders:(BOOL)folders target:(NSString *)target {
    if(window.attachedSheet || self.stopped)return;
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.title=folders?@"Add folders":@"Attach files";
    panel.message=folders?@"Read supported files in these folders and their subfolders until you revoke access or quit.":
                           @"Read these local files until you revoke access or quit. No upload.";
    panel.prompt=folders?@"Add read-only":@"Attach";
    panel.canChooseDirectories=folders;
    panel.canChooseFiles=!folders;
    panel.allowsMultipleSelection=YES;
    panel.canCreateDirectories=NO;
    panel.resolvesAliases=NO;
    panel.showsHiddenFiles=NO;
    [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse result){
        if(result==NSModalResponseOK)[self grant:panel.URLs target:target];
    }];
}
// Only a path typed into the native sheet can create a grant here. Neither
// JavaScript nor the model supplies the path, and the text never goes to a shell.
- (NSURL *)localItemForInput:(NSString *)input {
    NSString *path=[input stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if(path.length>=2 && (([path hasPrefix:@"\""] && [path hasSuffix:@"\""]) ||
                         ([path hasPrefix:@"'"] && [path hasSuffix:@"'"]))){
        path=[path substringWithRange:NSMakeRange(1,path.length-2)];
    }
    if([path hasPrefix:@"~/"])path=[NSHomeDirectory() stringByAppendingString:[path substringFromIndex:1]];
    if(![path hasPrefix:@"/"] || [path hasPrefix:@"//"] ||
       [path rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location!=NSNotFound)return nil;
    NSString *current=@"/";
    struct stat st={0};
    for(NSString *part in [path componentsSeparatedByString:@"/"]){
        if(!part.length)continue;
        if([part isEqual:@"."] || [part isEqual:@".."] ||
           ([current isEqual:@"/"] && ([part isEqual:@"net"] || [part isEqual:@"Network"])))return nil;
        current=[current stringByAppendingPathComponent:part];
        if(lstat(current.fileSystemRepresentation,&st)!=0 || S_ISLNK(st.st_mode) ||
           (st.st_flags & SF_DATALESS))return nil;
    }
    if([current isEqual:@"/"] || [current.lastPathComponent hasPrefix:@"."] ||
       (st.st_flags & UF_HIDDEN) || (!S_ISREG(st.st_mode) && !S_ISDIR(st.st_mode)))return nil;
    NSURL *url=[NSURL fileURLWithPath:current isDirectory:S_ISDIR(st.st_mode)];
    NSNumber *local=nil;
    if(![url getResourceValue:&local forKey:NSURLVolumeIsLocalKey error:nil] || !local.boolValue)return nil;
    return url;
}
- (void)showPathSheet:(NSWindow *)window target:(NSString *)target retry:(NSString *)prior {
    if(self.stopped || window.attachedSheet)return;
    NSAlert *sheet=[NSAlert new];
    sheet.messageText=@"Add a file or folder by path";
    NSString *help=@"Paste a full local path or start with ~/ for your home folder. Folders include subfolders. Access is read-only until you revoke it or quit.";
    sheet.informativeText=prior?[@"Couldn’t open that path. Check that the item is downloaded and isn’t a link.\n\n" stringByAppendingString:help]:help;
    NSTextField *field=[NSTextField textFieldWithString:prior?:@""];
    field.frame=NSMakeRect(0,0,390,26);
    field.placeholderString=@"~/Documents/Project";
    field.accessibilityLabel=@"Local file or folder path";
    field.usesSingleLineMode=YES;
    field.cell.scrollable=YES;
    sheet.accessoryView=field;
    [sheet addButtonWithTitle:@"Add read-only"];
    [sheet addButtonWithTitle:@"Cancel"].keyEquivalent=@"\e";
    sheet.window.initialFirstResponder=field;
    [sheet beginSheetModalForWindow:window completionHandler:^(NSModalResponse result){
        if(result!=NSAlertFirstButtonReturn || self.stopped)return;
        NSString *value=field.stringValue;
        NSURL *url=[self localItemForInput:value];
        if(url){[self grant:@[url] target:target];return;}
        dispatch_async(dispatch_get_main_queue(),^{[self showPathSheet:window target:target retry:value];});
    }];
    [field selectText:nil];
}
- (void)enterPathIn:(NSWindow *)window target:(NSString *)target {
    [self showPathSheet:window target:target retry:nil];
}
- (void)confirmDrop:(NSArray<NSURL *> *)urls inWindow:(NSWindow *)window target:(NSString *)target {
    if(self.stopped || window.attachedSheet)return;
    if(urls.count>16){[self warn:@"Select up to 16 files or folders at a time."];return;}
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"Add these sources with read-only access?";
    NSMutableArray *names=[NSMutableArray array];
    for(NSURL *url in urls)if(url.isFileURL && url.path)[names addObject:url.path];
    alert.informativeText=[NSString stringWithFormat:
        @"Folders include subfolders. Access ends when you revoke it or quit Local AI.\n\n%@",
        [names componentsJoinedByString:@"\n"]];
    [alert addButtonWithTitle:@"Add read-only"];
    [alert addButtonWithTitle:@"Cancel"];
    [alert beginSheetModalForWindow:window completionHandler:^(NSModalResponse result){
        if(result==NSAlertFirstButtonReturn)[self grant:urls target:target];
    }];
}
- (void)stop {
    self.stopped=YES;
    self.output.readabilityHandler=nil;
    [self.input closeAndReturnError:nil];
    self.event=nil;
}
@end
