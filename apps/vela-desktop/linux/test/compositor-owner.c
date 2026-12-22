// Owns the X compositor selection under a given name, as xwayland-satellite does.
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <string.h>
#include <unistd.h>
int main(int argc, char **argv) {
    Display *d=XOpenDisplay(NULL); if (!d || argc!=2) return 1;
    Window w=XCreateSimpleWindow(d,DefaultRootWindow(d),0,0,1,1,0,0,0);
    XChangeProperty(d,w,XInternAtom(d,"_NET_WM_NAME",False),XA_STRING,8,PropModeReplace,(unsigned char *)argv[1],strlen(argv[1]));
    XSetSelectionOwner(d,XInternAtom(d,"_NET_WM_CM_S0",False),w,CurrentTime);
    XSync(d,False);
    for (;;) pause();
}
