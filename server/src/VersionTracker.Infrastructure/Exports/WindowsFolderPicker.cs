// The Windows "select folder" dialog (IFileOpenDialog), shown by the local server on the user's own screen: a browser page cannot hand a folder path to a server. One dialog at a time, above other windows.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using VersionTracker.Application.Exports;

namespace VersionTracker.Infrastructure.Exports
{
    /// <summary>The folder dialog; unavailable off Windows or when the server listens beyond this computer.</summary>
    public sealed class WindowsFolderPicker : IFolderPicker
    {
        private const uint PickFolders = 0x20, ForceFileSystem = 0x40, NoChangeDir = 0x8;
        private const uint FileSysPath = 0x80058000;
        private const int ExTopMost = 0x8, ExToolWindow = 0x80, Popup = unchecked((int)0x80000000);
        private const int Cancelled = unchecked((int)0x800704C7);
        private readonly bool available;
        private int open;

        /// <summary>Creates the picker; localOnly = the server listens on this computer only, so its screen is the user's.</summary>
        public WindowsFolderPicker(bool localOnly) { available = localOnly && OperatingSystem.IsWindows() && Environment.UserInteractive; }

        /// <inheritdoc />
        public async Task<PickResult> PickAsync(string? start)
        {
            if (!available || !OperatingSystem.IsWindows()) return new PickResult("unavailable");
            if (Interlocked.Exchange(ref open, 1) == 1) return new PickResult("busy");
            try
            {
                return await OnDialogThread(start).ConfigureAwait(false);
            }
            finally
            {
                Interlocked.Exchange(ref open, 0);
            }
        }

        /// <summary>The shell dialog needs a thread of its own with a single-threaded apartment.</summary>
        [SupportedOSPlatform("windows")]
        private static Task<PickResult> OnDialogThread(string? start)
        {
            var done = new TaskCompletionSource<PickResult>(TaskCreationOptions.RunContinuationsAsynchronously);
            var thread = new Thread(() => Run(start, done)) { IsBackground = true, Name = "vt-folder-dialog" };
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
            return done.Task;
        }

        [SupportedOSPlatform("windows")]
        private static void Run(string? start, TaskCompletionSource<PickResult> done)
        {
            try { done.SetResult(Show(start)); }
            catch (Exception e) { done.SetException(e); }
        }

        [SupportedOSPlatform("windows")]
        private static PickResult Show(string? start)
        {
            // a hidden top-most owner keeps the dialog above the browser window
            IntPtr owner = CreateWindowEx(ExTopMost | ExToolWindow, "STATIC", "", Popup, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
            var dialog = (IFileOpenDialog)new FileOpenDialog();
            try
            {
                dialog.GetOptions(out uint options);
                dialog.SetOptions(options | PickFolders | ForceFileSystem | NoChangeDir);
                dialog.SetTitle("בחירת תיקייה");
                if (!string.IsNullOrWhiteSpace(start) && Directory.Exists(start))
                {
                    Guid id = typeof(IShellItem).GUID;
                    if (SHCreateItemFromParsingName(start, IntPtr.Zero, ref id, out IShellItem? item) == 0 && item is not null) dialog.SetFolder(item);
                }
                SetForegroundWindow(owner);
                int hr = dialog.Show(owner);
                if (hr == Cancelled) return new PickResult("cancelled");
                Marshal.ThrowExceptionForHR(hr);
                dialog.GetResult(out IShellItem chosen);
                chosen.GetDisplayName(FileSysPath, out string path);
                return new PickResult("picked", path);
            }
            finally
            {
                Marshal.ReleaseComObject(dialog);
                if (owner != IntPtr.Zero) DestroyWindow(owner);
            }
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "CreateWindowExW")]
        private static extern IntPtr CreateWindowEx(int exStyle, string className, string name, int style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool DestroyWindow(IntPtr window);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetForegroundWindow(IntPtr window);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHCreateItemFromParsingName(string path, IntPtr bindContext, ref Guid id, [MarshalAs(UnmanagedType.Interface)] out IShellItem? item);

        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
        private class FileOpenDialog { }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr bindContext, ref Guid handler, ref Guid id, out IntPtr result);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
            void GetAttributes(uint mask, out uint attributes);
            void Compare(IShellItem other, uint hint, out int order);
        }

        // the methods up to GetResult, in vtable order (IModalWindow, then IFileDialog)
        [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileOpenDialog
        {
            [PreserveSig] int Show(IntPtr owner);
            void SetFileTypes(uint count, IntPtr types);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem folder);
            void SetFolder(IShellItem folder);
            void GetFolder(out IShellItem folder);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem item);
        }
    }
}
