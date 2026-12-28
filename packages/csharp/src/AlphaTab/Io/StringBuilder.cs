namespace AlphaTab.Io;

internal class StringBuilder
{
    private readonly System.Text.StringBuilder _value = new System.Text.StringBuilder();

    public double Length => _value.Length;

    public void Append(string value)
    {
        _value.Append(value);
    }

    public void Clear()
    {
        _value.Clear();
    }

    public override string ToString()
    {
        return _value.ToString();
    }
}
