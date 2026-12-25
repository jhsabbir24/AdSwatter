#include <libproc.h>
#include <sys/proc_info.h>
#include <stddef.h>
#include <stdio.h>
int main(){printf("size %zu kind %zu fport %zu lport %zu fdinfo %zu type %zu TCP %d SOCKINFO %d FLAV %d LIST %d family %zu\n",sizeof(struct socket_fdinfo),offsetof(struct socket_fdinfo,psi.soi_kind),offsetof(struct socket_fdinfo,psi.soi_proto.pri_tcp.tcpsi_ini.insi_fport),offsetof(struct socket_fdinfo,psi.soi_proto.pri_tcp.tcpsi_ini.insi_lport),sizeof(struct proc_fdinfo),offsetof(struct proc_fdinfo,proc_fdtype),SOCKINFO_TCP,PROX_FDTYPE_SOCKET,PROC_PIDFDSOCKETINFO,PROC_PIDLISTFDS,offsetof(struct socket_fdinfo,psi.soi_family));}
