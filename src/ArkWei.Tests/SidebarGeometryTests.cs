using ArkWei.Host.Windowing;
using Rect = ArkWei.Host.Interop.Win32Interop.Rect;

namespace ArkWei.Tests;

public class SidebarGeometryTests
{
    [Theory]
    [InlineData(100, 1400, 1400)]
    [InlineData(480, 1850, 80)]
    [InlineData(100, 1850, 1450)]
    [InlineData(0, 1920, 1520)]
    public void SidebarPrefersOutsideThenOverlays(int left, int right, int expected)
    {
        var work = new Rect(0, 0, 1920, 1040);
        var result = WorkbenchGeometry.Sidebar(work, 1.25, new Rect(left, 30, right, 990), 320);
        Assert.Equal(new Rect(expected, 30, expected + 400, 990), result);
    }

    [Fact]
    public void SidebarFitsNegativeMonitorAndTaskbar()
    {
        var work = new Rect(-1920, 0, 0, 1040);
        var result = WorkbenchGeometry.Sidebar(work, 1.5, new Rect(-1920, -8, 0, 1088), 320);
        Assert.Equal(new Rect(-480, 0, 0, 1040), result);
    }
}
