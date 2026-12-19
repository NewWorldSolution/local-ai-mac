#import "ConversationExport.h"
#import <CoreText/CoreText.h>

@implementation ConversationExport
+ (NSData *)pdf:(NSAttributedString *)text {
    NSMutableData *out=[NSMutableData data];
    CGRect page=CGRectMake(0,0,595,842);
    CGDataConsumerRef consumer=CGDataConsumerCreateWithCFData((__bridge CFMutableDataRef)out);
    if(!consumer)return nil;
    CGContextRef ctx=CGPDFContextCreate(consumer,&page,NULL);
    CGDataConsumerRelease(consumer);
    if(!ctx)return nil;
    CTFramesetterRef frames=CTFramesetterCreateWithAttributedString((__bridge CFAttributedStringRef)text);
    CGPathRef area=CGPathCreateWithRect(CGRectMake(48,57,499,732),NULL);
    CFIndex at=0;
    NSInteger number=0;
    while(at<(CFIndex)text.length && number<2000) @autoreleasepool {
        CGPDFContextBeginPage(ctx,NULL);
        CGContextSetTextMatrix(ctx,CGAffineTransformIdentity);
        CTFrameRef frame=CTFramesetterCreateFrame(frames,CFRangeMake(at,0),area,NULL);
        CFRange visible=CTFrameGetVisibleStringRange(frame);
        CTFrameDraw(frame,ctx);
        CFRelease(frame);
        NSString *footer=[NSString stringWithFormat:@"Local AI     /     %ld",(long)++number];
        NSAttributedString *foot=[[NSAttributedString alloc] initWithString:footer attributes:@{
            NSFontAttributeName:[NSFont systemFontOfSize:9],NSForegroundColorAttributeName:[NSColor colorWithWhite:.35 alpha:1]}];
        CTLineRef line=CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)foot);
        CGContextSetTextPosition(ctx,48,30);
        CTLineDraw(line,ctx);
        CFRelease(line);
        CGPDFContextEndPage(ctx);
        if(visible.length<=0)break;
        at+=visible.length;
    }
    CGPathRelease(area);
    CFRelease(frames);
    CGPDFContextClose(ctx);
    CGContextRelease(ctx);
    return at==(CFIndex)text.length?out:nil;
}
+ (NSURL *)write:(NSDictionary *)request toDirectory:(NSURL *)directory {
    NSString *format=request[@"format"];
    NSArray *blocks=request[@"blocks"];
    if(!directory || ![@[@"md",@"pdf",@"docx"] containsObject:format] ||
       ![blocks isKindOfClass:NSArray.class] || !blocks.count)return nil;
    NSMutableAttributedString *styled=[[NSMutableAttributedString alloc] initWithString:@""];
    NSMutableString *md=[NSMutableString string];
    NSColor *accent=[NSColor colorWithSRGBRed:.23 green:.19 blue:.55 alpha:1];
    for(NSDictionary *block in blocks){
        if(![block isKindOfClass:NSDictionary.class] || ![block[@"text"] isKindOfClass:NSString.class])return nil;
        NSString *value=block[@"text"], *kind=block[@"kind"];
        BOOL title=[kind isEqual:@"title"], label=[kind isEqual:@"heading"], note=[kind isEqual:@"note"];
        [md appendFormat:@"%@%@\n\n",title?@"# ":label?@"## ":note?@"> ":@"",value];
        if(md.length>16*1024*1024)return nil;
        if([format isEqual:@"md"])continue;
        NSFont *font=title?[NSFont boldSystemFontOfSize:21]:label?[NSFont boldSystemFontOfSize:13]:
                     [NSFont systemFontOfSize:note?10:11.5];
        if([kind isEqual:@"code"])font=[NSFont monospacedSystemFontOfSize:9 weight:NSFontWeightRegular];
        if([kind isEqual:@"subheading"])font=[NSFont boldSystemFontOfSize:12];
        NSMutableParagraphStyle *paragraph=[NSMutableParagraphStyle new];
        paragraph.lineSpacing=2;paragraph.paragraphSpacing=label?5:9;
        paragraph.paragraphSpacingBefore=label?7:0;
        NSDictionary *style=@{NSFontAttributeName:font,NSParagraphStyleAttributeName:paragraph,
          NSForegroundColorAttributeName:(title||label)?accent:[NSColor colorWithWhite:note?.32:.1 alpha:1]};
        [styled appendAttributedString:[[NSAttributedString alloc] initWithString:[value stringByAppendingString:@"\n"] attributes:style]];
    }
    NSData *bytes=nil;
    if([format isEqual:@"md"])bytes=[md dataUsingEncoding:NSUTF8StringEncoding];
    else if([format isEqual:@"pdf"])bytes=[self pdf:styled];
    else bytes=[styled dataFromRange:NSMakeRange(0,styled.length)
       documentAttributes:@{NSDocumentTypeDocumentAttribute:NSOfficeOpenXMLTextDocumentType} error:nil];
    if(!bytes.length)return nil;
    NSDateFormatter *fmt=[NSDateFormatter new];
    fmt.locale=[NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    fmt.dateFormat=@"yyyy-MM-dd HH.mm.ss";
    NSString *file=[NSString stringWithFormat:@"Local AI %@ %@.%@",[fmt stringFromDate:NSDate.date],
                  [NSUUID.UUID.UUIDString substringToIndex:6],format];
    NSURL *url=[directory URLByAppendingPathComponent:file];
    if(![bytes writeToURL:url options:NSDataWritingWithoutOverwriting error:nil])return nil;
    return url;
}
@end
