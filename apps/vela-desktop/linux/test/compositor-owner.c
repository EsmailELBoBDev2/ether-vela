// Owns the X compositor selection under a given name, with either X11 string property type.
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
int main(int argc, char **argv) {
    Display *d=XOpenDisplay(NULL); if (!d || (argc!=2 && argc!=3)) return 1;
    Window w=XCreateSimpleWindow(d,DefaultRootWindow(d),0,0,1,1,0,0,0);
    Atom type=argc==3 && !strcmp(argv[2],"utf8") ? XInternAtom(d,"UTF8_STRING",False) : XA_STRING;
    XChangeProperty(d,w,XInternAtom(d,"_NET_WM_NAME",False),type,8,PropModeReplace,(unsigned char *)argv[1],strlen(argv[1]));
    XSetSelectionOwner(d,XInternAtom(d,"_NET_WM_CM_S0",False),w,CurrentTime);
    XSync(d,False);
    if (XGetSelectionOwner(d,XInternAtom(d,"_NET_WM_CM_S0",False))!=w) return 1;
    puts("ready");
    fflush(stdout);
    for (;;) pause();
}
