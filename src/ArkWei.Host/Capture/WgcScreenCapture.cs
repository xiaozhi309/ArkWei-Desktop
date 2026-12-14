using System.Diagnostics;
using System.Runtime.InteropServices;
using ArkWei.Host.Interop;
using ArkWei.Recognition.Imaging;

namespace ArkWei.Host.Capture;

// The WinRT interfaces are called through their published ABI so the host can
// target plain net8.0-windows without a Windows SDK projection.
internal static unsafe class WgcScreenCapture
{
    private const int Bgra8 = 87;
    private const uint Staging = 3;
    private const uint CpuRead = 0x20000;
    private const uint MapRead = 1;
    private const uint DeviceBgraSupport = 0x20;
    private const int IInspectableSlots = 6;
    private const int IUnknownSlots = 3;

    private static readonly Guid CaptureItemInterop = new("3628e81b-3cac-4c60-b7f4-23ce0e0c3356");
    private static readonly Guid CaptureItem = new("79c3f95b-31f7-4ec2-a464-632ef5d30760");
    private static readonly Guid FreeThreadedPool = new("589b103f-6bbc-5df5-a991-02e28b3b66d5");
    private static readonly Guid Direct3DDevice = new("a37624ab-8d5f-4650-9d3e-9eae3d9bc670");
    private static readonly Guid Multithread = new("9b7e4e00-342c-4106-a19f-4f2704f689f0");
    private static readonly Guid DxgiDevice = new("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
    private static readonly Guid DxgiInterfaceAccess = new("a9b3d012-3df2-4ee3-b8d1-8695f457d3c1");
    private static readonly Guid Texture2D = new("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    private static readonly Guid Closable = new("30d5a829-7fa4-4026-83bb-d75bae4ea99e");
    private static readonly Guid CaptureSession2 = new("2c39ae40-7d2e-5044-804e-8b6799d4cf9e");

    [StructLayout(LayoutKind.Sequential)]
    private struct Size { internal int Width, Height; }

    [StructLayout(LayoutKind.Sequential)]
    private struct TextureDescription
    {
        internal uint Width, Height, MipLevels, ArraySize, Format, SampleCount, SampleQuality,
            Usage, BindFlags, CpuAccessFlags, MiscFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MappedResource { internal nint Data; internal uint RowPitch, DepthPitch; }

    [DllImport("combase.dll")] private static extern int RoInitialize(uint type);
    [DllImport("combase.dll")] private static extern void RoUninitialize();
    [DllImport("combase.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int WindowsCreateString(string source, uint length, out nint value);
    [DllImport("combase.dll")] private static extern int WindowsDeleteString(nint value);
    [DllImport("combase.dll")] private static extern int RoGetActivationFactory(nint name, in Guid iid, out nint factory);
    [DllImport("d3d11.dll")] private static extern int D3D11CreateDevice(nint adapter, uint driverType, nint software,
        uint flags, nint featureLevels, uint featureLevelCount, uint sdkVersion, out nint device,
        nint chosenFeatureLevel, out nint context);
    [DllImport("d3d11.dll")] private static extern int CreateDirect3D11DeviceFromDXGIDevice(nint dxgi, out nint device);

    internal static RgbaImage? Capture(nint window, CancellationToken token, Func<RgbaImage,bool>? deliverAndWait = null)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 18362)) return null;

        // This method runs on a worker thread. The frame pool owns its own
        // dispatcher, so there is no requirement to pump UI messages here.
        Check(RoInitialize(1));
        nint device = 0, context = 0, runtimeDevice = 0, item = 0, pool = 0, session = 0, frame = 0;
        try
        {
            Check(D3D11CreateDevice(0, 1, 0, DeviceBgraSupport, 0, 0, 7, out device, 0, out context));
            nint threading = Query(context, Multithread);
            try
            {
                var protect = (delegate* unmanaged[Stdcall]<nint, int, int>)Slot(threading, IUnknownSlots + 2);
                protect(threading, 1);
            }
            finally { Release(threading); }

            nint dxgi = Query(device, DxgiDevice);
            nint inspectable = 0;
            try
            {
                Check(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out inspectable));
                runtimeDevice = Query(inspectable, Direct3DDevice);
            }
            finally
            {
                Release(inspectable);
                Release(dxgi);
            }

            nint itemFactory = Factory("Windows.Graphics.Capture.GraphicsCaptureItem", CaptureItemInterop);
            try
            {
                var create = (delegate* unmanaged[Stdcall]<nint, nint, Guid*, nint*, int>)Slot(itemFactory, IUnknownSlots);
                Guid iid = CaptureItem;
                Check(create(itemFactory, window, &iid, &item));
            }
            finally { Release(itemFactory); }

            Size size;
            var itemSize = (delegate* unmanaged[Stdcall]<nint, Size*, int>)Slot(item, IInspectableSlots + 1);
            Check(itemSize(item, &size));
            if (size.Width <= 0 || size.Height <= 0) return null;

            nint poolFactory = Factory("Windows.Graphics.Capture.Direct3D11CaptureFramePool", FreeThreadedPool);
            try
            {
                var create = (delegate* unmanaged[Stdcall]<nint, nint, int, int, Size, nint*, int>)
                    Slot(poolFactory, IInspectableSlots);
                Check(create(poolFactory, runtimeDevice, Bgra8, 2, size, &pool));
            }
            finally { Release(poolFactory); }

            var createSession = (delegate* unmanaged[Stdcall]<nint, nint, nint*, int>)Slot(pool, IInspectableSlots + 4);
            Check(createSession(pool, item, &session));
            if (Marshal.QueryInterface(session, in CaptureSession2, out nint cursorSettings) >= 0)
            {
                try
                {
                    var setCursor = (delegate* unmanaged[Stdcall]<nint, byte, int>)Slot(cursorSettings, IInspectableSlots + 1);
                    setCursor(cursorSettings, 0);
                }
                finally { Release(cursorSettings); }
            }

            var start = (delegate* unmanaged[Stdcall]<nint, int>)Slot(session, IInspectableSlots);
            Check(start(session));
            var next = (delegate* unmanaged[Stdcall]<nint, nint*, int>)Slot(pool, IInspectableSlots + 1);
            bool first = true;
            while (true)
            {
                // Discard queued frames from the previous recognition interval.
                for (int i = 0; !first && i < 2; i++)
                {
                    Check(next(pool, &frame));
                    if (frame == 0) break;
                    Close(frame);
                    frame = 0;
                }
                first = false;
                long started = Stopwatch.GetTimestamp();
                do
                {
                    token.ThrowIfCancellationRequested();
                    Check(next(pool, &frame));
                    if (frame != 0) break;
                    token.WaitHandle.WaitOne(15);
                }
                while (Stopwatch.GetElapsedTime(started) < TimeSpan.FromMilliseconds(450));
                if (frame == 0) return null;
                var image = ReadFrame(frame, device, context, window);
                Close(frame);
                frame = 0;
                if (image == null || deliverAndWait == null) return image;
                if (!deliverAndWait(image)) return null;
            }
        }
        finally
        {
            Close(frame);
            Close(session);
            Close(pool);
            Release(item);
            Close(runtimeDevice);
            Release(context);
            Release(device);
            RoUninitialize();
        }
    }

    private static RgbaImage? ReadFrame(nint frame, nint device, nint context, nint window)
    {
        Size size;
        var contentSize = (delegate* unmanaged[Stdcall]<nint, Size*, int>)Slot(frame, IInspectableSlots + 2);
        Check(contentSize(frame, &size));
        if (Win32Interop.ClientBounds(window) is not { } client) return null;
        var origin = client;
        if (size.Width != client.Width || size.Height != client.Height)
        {
            // WGC captures the visible frame. Fall back to GetWindowRect if the
            // compositor reports dimensions that include the resize borders.
            if (Win32Interop.FrameBounds(window) is { } extended &&
                extended.Width == size.Width && extended.Height == size.Height)
                origin = extended;
            else if (Win32Interop.GetWindowRect(window, out var outer) &&
                outer.Width == size.Width && outer.Height == size.Height)
                origin = outer;
            else
                return null;
        }

        int left = client.Left - origin.Left;
        int top = client.Top - origin.Top;
        if (left < 0 || top < 0 || left + client.Width > size.Width || top + client.Height > size.Height)
            return null;

        nint surface = 0, access = 0, texture = 0, staging = 0;
        try
        {
            var getSurface = (delegate* unmanaged[Stdcall]<nint, nint*, int>)Slot(frame, IInspectableSlots);
            Check(getSurface(frame, &surface));
            access = Query(surface, DxgiInterfaceAccess);
            var getTexture = (delegate* unmanaged[Stdcall]<nint, Guid*, nint*, int>)Slot(access, IUnknownSlots);
            Guid iid = Texture2D;
            Check(getTexture(access, &iid, &texture));

            // ID3D11Texture2D::GetDesc, ID3D11Device::CreateTexture2D and
            // ID3D11DeviceContext::{CopyResource, Map, Unmap}.
            TextureDescription description;
            var describe = (delegate* unmanaged[Stdcall]<nint, TextureDescription*, void>)Slot(texture, 10);
            describe(texture, &description);
            if (description.Format != Bgra8 || size.Width > description.Width || size.Height > description.Height)
                return null;

            description.Usage = Staging;
            description.BindFlags = 0;
            description.CpuAccessFlags = CpuRead;
            description.MiscFlags = 0;
            var createTexture = (delegate* unmanaged[Stdcall]<nint, TextureDescription*, nint, nint*, int>)Slot(device, 5);
            Check(createTexture(device, &description, 0, &staging));
            var copy = (delegate* unmanaged[Stdcall]<nint, nint, nint, void>)Slot(context, 47);
            copy(context, staging, texture);
            var map = (delegate* unmanaged[Stdcall]<nint, nint, uint, uint, uint, MappedResource*, int>)Slot(context, 14);
            MappedResource mapped;
            Check(map(context, staging, 0, MapRead, 0, &mapped));
            try
            {
                int stride = checked(client.Width * 4);
                var pixels = new byte[checked(stride * client.Height)];
                for (int row = 0; row < client.Height; row++)
                {
                    nint source = mapped.Data + checked((top + row) * (int)mapped.RowPitch + left * 4);
                    Marshal.Copy(source, pixels, row * stride, stride);
                }
                for (int i = 3; i < pixels.Length; i += 4) pixels[i] = 255;
                return RgbaImage.FromBgra(client.Width, client.Height, pixels);
            }
            finally
            {
                var unmap = (delegate* unmanaged[Stdcall]<nint, nint, uint, void>)Slot(context, 15);
                unmap(context, staging, 0);
            }
        }
        finally
        {
            Release(staging);
            Release(texture);
            Release(access);
            Release(surface);
        }
    }

    private static nint Factory(string name, Guid iid)
    {
        Check(WindowsCreateString(name, (uint)name.Length, out nint className));
        try
        {
            Check(RoGetActivationFactory(className, in iid, out nint factory));
            return factory;
        }
        finally { WindowsDeleteString(className); }
    }

    private static nint Query(nint value, Guid iid)
    {
        Check(Marshal.QueryInterface(value, in iid, out nint result));
        return result;
    }

    private static void Close(nint value)
    {
        if (value == 0) return;
        if (Marshal.QueryInterface(value, in Closable, out nint closeable) >= 0)
        {
            var close = (delegate* unmanaged[Stdcall]<nint, int>)Slot(closeable, IInspectableSlots);
            close(closeable);
            Release(closeable);
        }
        Release(value);
    }

    private static void Release(nint value) { if (value != 0) Marshal.Release(value); }
    private static void Check(int result) => Marshal.ThrowExceptionForHR(result, new nint(-1));
    private static nint Slot(nint value, int slot) => (*(nint**)value)[slot];
}
