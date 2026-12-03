import re,sys,subprocess
f=sys.argv[1]; lim=int(sys.argv[2]) if len(sys.argv)>2 else 10**9
out=subprocess.run(['ffmpeg','-v','error','-i',f,'-vf','crop=400:300:340:950,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-','-f','null','-'],capture_output=True,text=True).stdout
fr=None;bad=[]
for l in out.split('\n'):
    m=re.search(r'frame:(\d+)',l)
    if m: fr=int(m.group(1))
    m=re.search(r'YAVG=([\d.]+)',l)
    if m and fr is not None and fr<lim and float(m.group(1))<120: bad.append(fr)
print(len(bad),bad)
